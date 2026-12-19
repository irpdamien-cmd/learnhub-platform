import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Header, HttpCode, Injectable, NotFoundException, Param, Patch, Post, Query, Res, StreamableFile } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { Me, Need } from './auth.js';
import { audit, type CurrentUser, Db, formatKigali, inSchool, parse, text, type Tx, uuid } from './common.js';
import type { Prisma } from './generated/prisma/client.js';
import { Notifier } from './notifications.js';
import { type ReportData, reportPdf } from './pdf.js';
import { People } from './records.js';
import { Settings } from './settings.js';
import { disposition } from './storage.js';

type Kind = 'MIDTERM' | 'END_OF_TERM';
type Frozen = Omit<ReportData, 'institution' | 'headComment' | 'approvedBy' | 'approvedOn' | 'photo' | 'provisional'>;

const LABEL: Record<string, string> = { QUIZ: 'Quiz', CHAPTER_TEST: 'Chapter test', ASSIGNMENT: 'Assignment', MIDTERM: 'Midterm', END_OF_TERM: 'End of term' };
const round1 = (n: number) => Math.round(n * 10) / 10;
const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;

@Injectable()
export class Reports {
  constructor(private readonly db: Db, private readonly settings: Settings, private readonly people: People) {}

  /**
   * Collects the reports of one class from recorded marks. Missing rules leave a gap and a note, never a guess.
   * A student sees only results that are already released.
   */
  async build(classId: string, termId: string, kind: Kind, forStudent?: string): Promise<{ studentId: string; data: Frozen }[]> {
    const [group, term, grades, weights, showPosition, basis] = await Promise.all([
      this.db.classGroup.findUniqueOrThrow({ where: { id: classId }, include: { school: true, combination: { include: { subjects: { include: { subject: true } } } }, students: { where: { status: 'ACTIVE' }, include: { user: true } } } }),
      this.db.term.findUniqueOrThrow({ where: { id: termId }, include: { year: true } }),
      this.settings.get('reports.grades'), this.settings.get('reports.weights'), this.settings.get('reports.show_position'), this.settings.get('reports.attempt'),
    ]);
    const kinds = kind === 'MIDTERM' ? (['QUIZ', 'CHAPTER_TEST', 'ASSIGNMENT', 'MIDTERM'] as const) : (['QUIZ', 'CHAPTER_TEST', 'ASSIGNMENT', 'MIDTERM', 'END_OF_TERM'] as const);
    const assessments = await this.db.assessment.findMany({
      where: { classId, termId, published: true, kind: { in: [...kinds] }, ...(forStudent ? { OR: [{ release: 'IMMEDIATE' }, { released: true }, { release: 'AFTER_CLOSE', closesAt: { lt: new Date() } }] } : {}) }, orderBy: { opensAt: 'asc' },
      include: { attempts: { where: { status: { in: ['GRADED', 'VOIDED'] } }, orderBy: { number: 'asc' } }, chapter: true },
    });
    const attendance = await this.db.attendance.findMany({
      where: { student: { classId }, lesson: { startsAt: { gte: term.startsOn, lt: new Date(term.endsOn.getTime() + 86_400_000) } } }, select: { studentId: true, status: true },
    });

    const notes: string[] = [`Where a student took an assessment more than once, the ${basis === 'BEST' ? 'best' : 'latest'} result is used.`];
    if (kind === 'END_OF_TERM' && !weights) notes.push('Subject totals are not shown because the school has not set how much each assessment counts.');
    if (!grades) notes.push('Letter grades are not shown because the school has not set a grading scale.');

    const out = group.students.filter((s) => !forStudent || s.id === forStudent).map((s) => {
      const weak = new Set<string>();
      const subjects = group.combination.subjects.map(({ subject }) => {
        const marks = assessments.filter((a) => a.subjectId === subject.id).flatMap((a) => {
          const mine = a.attempts.filter((t) => t.studentId === s.id && t.percentage !== null);
          const t = basis === 'BEST' ? mine.toSorted((x, y) => y.percentage! - x.percentage!)[0] : mine.at(-1);
          if (!t) return [];
          if (t.percentage! < a.passMark) weak.add(`${subject.name}${a.chapter ? `: ${a.chapter.title}` : ''}`);
          return [{ kind: a.kind, label: LABEL[a.kind] ?? a.kind, marks: t.marks ?? 0, maxMarks: t.maxMarks ?? 0, percentage: t.percentage! }];
        });
        const average = (k: string) => {
          const list = marks.filter((m) => m.kind === k).map((m) => m.percentage);
          return list.length ? mean(list) : null;
        };
        let percentage: number | null = null;
        if (kind === 'MIDTERM') percentage = average('MIDTERM');
        else if (weights) {
          // Every part that counts must have a mark. A missing exam is not treated as zero.
          const parts = kinds.filter((k) => weights[k] > 0).map((k) => ({ weight: weights[k], value: average(k) }));
          if (parts.every((p) => p.value !== null)) percentage = parts.reduce((sum, p) => sum + (p.value! * p.weight) / 100, 0);
        }
        const grade = percentage === null ? null : (grades?.toSorted((a, b) => b.from - a.from).find((g) => percentage! >= g.from)?.grade ?? null);
        return { name: subject.name, parts: marks.map(({ label, marks: m, maxMarks }) => ({ label, marks: m, maxMarks })), percentage: percentage === null ? null : round1(percentage), grade, remark: null };
      });
      const totals = subjects.flatMap((x) => (x.percentage === null ? [] : [x.percentage]));
      const mine = attendance.filter((a) => a.studentId === s.id && a.status !== 'EXCUSED');
      const attended = mine.filter((a) => a.status !== 'ABSENT').length;
      const data: Frozen = {
        kind, school: group.school.name, student: s.user.fullName, registrationNumber: s.registrationNumber ?? '', year: term.year.name, term: term.number, combination: group.combination.name, className: group.name,
        subjects, average: totals.length && totals.length === subjects.length ? round1(mean(totals)) : null, position: null,
        attendance: { attended, total: mine.length, percentage: mine.length ? (attended / mine.length) * 100 : null },
        improve: [...weak].slice(0, 8), notes: [...notes, ...(totals.length < subjects.length ? ['The average appears only when every subject has a total.'] : [])],
      };
      return { studentId: s.id, data };
    });
    if (showPosition && !forStudent) {
      const averages = out.flatMap((r) => (r.data.average === null ? [] : [r.data.average]));
      for (const r of out) if (r.data.average !== null) r.data.position = `${averages.filter((a) => a > r.data.average!).length + 1} of ${averages.length}`;
    }
    return out;
  }

  async pdf(reportId: string): Promise<{ name: string; file: Buffer }> {
    const r = await this.db.academicReport.findUniqueOrThrow({ where: { id: reportId }, include: { student: { select: { userId: true } } } });
    const head = r.approvedById ? await this.db.user.findUnique({ where: { id: r.approvedById } }) : null;
    const data = r.data as unknown as Frozen;
    const file = await reportPdf({ ...data, institution: await this.settings.all(), photo: (await this.people.photo(r.student.userId))?.path ?? null, headComment: r.headComment, approvedBy: head?.fullName ?? null, approvedOn: r.approvedAt ? formatKigali(r.approvedAt, { dateStyle: 'long' }) : null });
    return { name: `${data.registrationNumber.replace(/\W+/g, '-')}-term-${data.term}-${data.kind.toLowerCase()}.pdf`, file };
  }

  /** The same paper before approval, marked as not final. */
  async livePdf(data: Frozen, userId: string): Promise<{ name: string; file: Buffer }> {
    const file = await reportPdf({
      ...data, institution: await this.settings.all(), photo: (await this.people.photo(userId))?.path ?? null, headComment: null, approvedBy: null, approvedOn: null,
      provisional: `Marks recorded up to ${formatKigali(new Date(), { dateStyle: 'long', timeStyle: 'short' })}. This is not the final report.`,
    });
    return { name: `${data.registrationNumber.replace(/\W+/g, '-')}-marks-so-far.pdf`, file };
  }

  /** Puts new marks into reports that wait for the head teacher. Comments stay, and approved reports never change. */
  async refresh(): Promise<number> {
    const waiting = await this.db.academicReport.findMany({ where: { status: { not: 'APPROVED' }, student: { classId: { not: null } } }, select: { id: true, studentId: true, termId: true, kind: true, data: true, student: { select: { classId: true } } } });
    let changed = 0;
    for (const list of Map.groupBy(waiting, (r) => `${r.student.classId} ${r.termId} ${r.kind}`).values()) {
      const rows = await this.build(list[0]!.student.classId!, list[0]!.termId, list[0]!.kind);
      for (const report of list) {
        const fresh = rows.find((r) => r.studentId === report.studentId)?.data;
        if (!fresh) continue;
        const old = report.data as unknown as Frozen;
        for (const s of fresh.subjects) s.remark = old.subjects.find((x) => x.name === s.name)?.remark ?? null;
        // The database stores keys in its own order, so compare without regard to order.
        if (isDeepStrictEqual(JSON.parse(JSON.stringify(fresh)), old)) continue;
        changed += (await this.db.academicReport.updateMany({ where: { id: report.id, status: { not: 'APPROVED' } }, data: { data: fresh as unknown as Prisma.InputJsonObject } })).count;
      }
    }
    return changed;
  }
}

@Controller('reports')
export class ReportController {
  constructor(private readonly db: Db, private readonly reports: Reports, private readonly notifier: Notifier) {}

  @Need('reports.prepare', 'reports.approve') @Get()
  async list(@Me() me: CurrentUser, @Query() query: unknown) {
    const q = parse(z.object({ termId: uuid.optional(), classId: uuid.optional(), kind: z.enum(['MIDTERM', 'END_OF_TERM']).optional() }), query);
    return this.db.academicReport.findMany({
      where: { student: { ...inSchool(me), ...(q.classId ? { classId: q.classId } : {}) }, ...(q.termId ? { termId: q.termId } : {}), ...(q.kind ? { kind: q.kind } : {}) },
      orderBy: [{ createdAt: 'desc' }, { student: { user: { fullName: 'asc' } } }], take: 500,
      include: { term: { select: { number: true } }, student: { select: { registrationNumber: true, user: { select: { fullName: true } }, class: { select: { name: true } } } } },
    });
  }

  /** Builds or refreshes drafts. Reports that are already approved are never changed. */
  @Need('reports.prepare') @Post('prepare') @HttpCode(200)
  async prepare(@Me() me: CurrentUser, @Body() body: unknown) {
    const input = parse(z.object({ classId: uuid, termId: uuid, kind: z.enum(['MIDTERM', 'END_OF_TERM']) }), body);
    const group = await this.db.classGroup.findFirst({ where: { id: input.classId, ...inSchool(me) } });
    if (!group) throw new NotFoundException('Class not found');
    if (!(await this.db.term.findFirst({ where: { id: input.termId, yearId: group.yearId } }))) throw new BadRequestException('Choose a term of this school year');
    const rows = await this.reports.build(input.classId, input.termId, input.kind);
    let prepared = 0;
    await this.db.$transaction(async (tx) => {
      for (const r of rows) {
        const data = r.data as unknown as Prisma.InputJsonObject;
        await tx.academicReport.createMany({ data: [{ studentId: r.studentId, termId: input.termId, kind: input.kind, data }], skipDuplicates: true });
        const { count } = await tx.academicReport.updateMany({ where: { studentId: r.studentId, termId: input.termId, kind: input.kind, status: { not: 'APPROVED' } }, data: { data, status: 'SUBMITTED' } });
        prepared += count;
      }
      await audit(tx, me, 'reports.prepared', 'ClassGroup', group.id, { ...input, prepared });
    }, { timeout: 60_000 });
    return { prepared, alreadyApproved: rows.length - prepared };
  }

  private async one(me: CurrentUser, id: string) {
    const report = await this.db.academicReport.findFirst({ where: { id: parse(uuid, id), student: inSchool(me) }, include: { student: { select: { userId: true } } } });
    if (!report) throw new NotFoundException('Report not found');
    return report;
  }

  @Need('reports.prepare') @Patch(':id')
  async comment(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const input = parse(z.object({ headComment: text(1000).optional(), remarks: z.record(z.string(), z.string().max(200)).optional() }), body);
    const report = await this.one(me, id);
    if (report.status === 'APPROVED') throw new ConflictException('This report is approved and can no longer change');
    const data = structuredClone(report.data) as unknown as Frozen;
    for (const s of data.subjects) if (input.remarks?.[s.name] !== undefined) s.remark = input.remarks[s.name] || null;
    await this.db.$transaction(async (tx) => {
      await tx.academicReport.update({ where: { id: report.id }, data: { data: data as unknown as Prisma.InputJsonObject, ...(input.headComment ? { headComment: input.headComment } : {}) } });
      await audit(tx, me, 'report.commented', 'AcademicReport', report.id);
    });
    return { ok: true };
  }

  /** The school's own head teacher signs. Nobody else can, not even the Main Administrator. */
  @Need('reports.approve') @Post('approve') @HttpCode(200)
  async approve(@Me() me: CurrentUser, @Body() body: unknown) {
    if (me.role !== 'HEAD_OF_SCHOOL') throw new ForbiddenException("Reports are signed by the school's head teacher");
    const { ids } = parse(z.object({ ids: z.array(uuid).min(1).max(500) }), body);
    let approved = 0;
    await this.db.$transaction(async (tx: Tx) => {
      const reports = await tx.academicReport.findMany({ where: { id: { in: ids }, status: 'SUBMITTED', student: { schoolId: me.schoolId! } }, include: { student: { select: { userId: true } } } });
      for (const r of reports) {
        await tx.academicReport.update({ where: { id: r.id }, data: { status: 'APPROVED', approvedById: me.id, approvedAt: new Date() } });
        await this.notifier.send(tx, r.student.userId, 'report.ready', { kind: r.kind === 'MIDTERM' ? 'midterm' : 'end-of-term' }, `report:${r.id}`);
        await audit(tx, me, 'report.approved', 'AcademicReport', r.id);
      }
      approved = reports.length;
    }, { timeout: 60_000 });
    return { approved };
  }

  @Need('learn') @Get('mine')
  mine(@Me() me: CurrentUser) {
    if (!me.studentId) return [];
    return this.db.academicReport.findMany({ where: { studentId: me.studentId, status: 'APPROVED' }, orderBy: { approvedAt: 'desc' }, select: { id: true, kind: true, approvedAt: true, term: { select: { number: true, year: { select: { name: true } } } } } });
  }

  // ── Marks as they arrive, before anyone prepares a report ──

  @Need('marks.view', 'reports.prepare') @Get('live')
  async live(@Me() me: CurrentUser, @Query() query: unknown) {
    const q = parse(z.object({ classId: uuid, termId: uuid.optional(), kind: z.enum(['MIDTERM', 'END_OF_TERM']).default('END_OF_TERM') }), query);
    const group = await this.db.classGroup.findFirst({ where: { id: q.classId, ...inSchool(me), ...(me.role === 'TEACHER' ? { assignments: { some: { teacherId: me.id } } } : {}) }, include: { assignments: { where: { teacherId: me.id }, include: { subject: true } } } });
    if (!group) throw new NotFoundException('Class not found');
    const term = await this.term(group.yearId, q.termId);
    const rows = await this.reports.build(group.id, term.id, q.kind);
    // A teacher sees the marks of the subjects they teach in this class.
    const mine = new Set(group.assignments.map((a) => a.subject.name));
    return {
      term: { id: term.id, number: term.number }, className: group.name,
      students: rows.map(({ studentId, data }) => ({ studentId, name: data.student, registrationNumber: data.registrationNumber, average: me.role === 'TEACHER' ? null : data.average, subjects: data.subjects.filter((s) => me.role !== 'TEACHER' || mine.has(s.name)) })),
    };
  }

  /** The term that runs now, or the last one that has started. */
  private async term(yearId: string, id?: string) {
    const terms = await this.db.term.findMany({ where: { yearId }, orderBy: { number: 'asc' } });
    const term = id ? terms.find((t) => t.id === id) : (terms.findLast((t) => t.startsOn <= new Date()) ?? terms[0]);
    if (!term) throw new NotFoundException('Term not found');
    return term;
  }

  private async student(studentId: string, forStudent: boolean) {
    const s = await this.db.student.findUnique({ where: { id: studentId }, include: { class: true } });
    if (!s?.class || s.status !== 'ACTIVE') throw new NotFoundException('Marks appear here once the student has a class');
    const term = await this.term(s.class.yearId);
    const [row] = await this.reports.build(s.class.id, term.id, 'END_OF_TERM', forStudent ? s.id : undefined).then((rows) => rows.filter((r) => r.studentId === s.id));
    if (!row) throw new NotFoundException('Student not found');
    return { data: row.data, userId: s.userId };
  }

  @Need('learn') @Get('live/mine')
  async liveMine(@Me() me: CurrentUser) {
    if (!me.studentId) throw new NotFoundException('Your learning account is not open yet');
    return (await this.student(me.studentId, true)).data;
  }

  @Need('learn') @Get('live/mine/pdf') @Header('content-type', 'application/pdf')
  async liveMinePdf(@Me() me: CurrentUser, @Res({ passthrough: true }) res: FastifyReply) {
    if (!me.studentId) throw new NotFoundException('Your learning account is not open yet');
    const { data, userId } = await this.student(me.studentId, true);
    const { name, file } = await this.reports.livePdf(data, userId);
    res.header('content-disposition', disposition('attachment', name));
    return new StreamableFile(file);
  }

  @Need('reports.prepare', 'students.records') @Get('live/:studentId/pdf') @Header('content-type', 'application/pdf')
  async liveStudentPdf(@Me() me: CurrentUser, @Param('studentId') studentId: string, @Res({ passthrough: true }) res: FastifyReply) {
    if (!(await this.db.student.findFirst({ where: { id: parse(uuid, studentId), ...inSchool(me) } }))) throw new NotFoundException('Student not found');
    const { data, userId } = await this.student(studentId, false);
    const { name, file } = await this.reports.livePdf(data, userId);
    res.header('content-disposition', disposition('attachment', name));
    return new StreamableFile(file);
  }

  @Need('learn', 'reports.prepare', 'reports.approve') @Get(':id/pdf') @Header('content-type', 'application/pdf')
  async pdf(@Me() me: CurrentUser, @Param('id') id: string, @Res({ passthrough: true }) res: FastifyReply) {
    if (me.role === 'STUDENT') {
      const own = await this.db.academicReport.findFirst({ where: { id: parse(uuid, id), studentId: me.studentId ?? '', status: 'APPROVED' } });
      if (!own) throw new NotFoundException('Report not found');
    } else await this.one(me, id);
    const { name, file } = await this.reports.pdf(id);
    res.header('content-disposition', disposition('attachment', name));
    return new StreamableFile(file);
  }
}
