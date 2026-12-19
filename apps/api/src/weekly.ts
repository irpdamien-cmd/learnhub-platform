import { BadRequestException, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, Query, Res, StreamableFile } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { Me } from './auth.js';
import { addDays, audit, type CurrentUser, Db, formatKigali, inSchool, isoDate, kigaliTime, kigaliToday, parse, uuid } from './common.js';
import { CHANNEL_NAMES, Finance, francs } from './finance.js';
import type { RoleName } from './generated/prisma/enums.js';
import { weeklyPdf, type WeeklyData } from './pdf.js';
import { type Permission, permissionsFor } from './permissions.js';
import { ROLE_NAMES } from './records.js';
import { Settings } from './settings.js';
import { disposition } from './storage.js';

const MARK: Record<string, string> = { PRESENT: 'Present', LATE: 'Late', ABSENT: 'Absent', EXCUSED: 'Excused' };
const dayTime = (d: Date) => formatKigali(d, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const percent = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : 'None yet');
const SHOWN = 40;

/** Monday of the week that holds this date. */
export function monday(date: string): string {
  return addDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7));
}

interface Person { id: string; fullName: string; role: RoleName; schoolId: string | null; permissions: Set<Permission>; studentId: string | null }
type Window = { gte: Date; lt: Date };
type Content = Pick<WeeklyData, 'facts' | 'tables'>;

/** Every figure is counted from the records of the week when the report is opened. Nothing is typed in. */
@Injectable()
export class Weekly {
  constructor(private readonly db: Db, private readonly finance: Finance, private readonly settings: Settings) {}

  async build(person: Person, week: string, options: { money: boolean } = { money: true }): Promise<WeeklyData> {
    const window = { gte: kigaliTime(week, 0), lt: kigaliTime(addDays(week, 7), 0) };
    const content = person.studentId ? await this.student(person.studentId, window, options.money) : person.role === 'TEACHER' ? await this.teacher(person.id, person.schoolId, window) : person.role === 'STUDENT' ? { facts: [], tables: [] } : await this.staff(person, window);
    const label = (d: string) => formatKigali(new Date(d), { dateStyle: 'long' });
    return { title: 'Weekly report', name: person.fullName, role: ROLE_NAMES[person.role], period: `${label(week)} to ${label(addDays(week, 6))}`, ...content };
  }

  private async student(studentId: string, window: Window, money: boolean): Promise<Content> {
    const now = new Date();
    const s = await this.db.student.findUniqueOrThrow({ where: { id: studentId }, select: { classId: true, schoolId: true } });
    const [finished, watched, lessons, tests, payments, office, waiting] = await Promise.all([
      this.db.lessonProgress.findMany({ where: { studentId, completedAt: window }, orderBy: { completedAt: 'asc' }, select: { completedAt: true, material: { select: { title: true, kind: true, subject: { select: { name: true } } } } } }),
      this.db.lessonProgress.count({ where: { studentId, completedAt: null, updatedAt: window, seconds: { gt: 0 } } }),
      this.db.lesson.findMany({ where: { startsAt: window, OR: [{ classId: s.classId ?? '00000000-0000-0000-0000-000000000000' }, { attendance: { some: { studentId } } }] }, orderBy: { startsAt: 'asc' }, select: { startsAt: true, status: true, subject: { select: { name: true } }, attendance: { where: { studentId }, select: { status: true } } } }),
      this.db.attempt.findMany({
        where: { studentId, submittedAt: window }, orderBy: { submittedAt: 'asc' },
        select: { status: true, marks: true, maxMarks: true, percentage: true, assessment: { select: { title: true, release: true, released: true, closesAt: true, subject: { select: { name: true } } } } },
      }),
      money ? this.db.ledgerEntry.findMany({ where: { studentId, kind: 'PAYMENT', createdAt: window, reversedBy: null }, select: { amount: true } }) : [],
      this.db.officeClass.findMany({ where: { schoolId: s.schoolId, startsAt: window, cancelledAt: null }, select: { title: true, startsAt: true, attendance: { where: { studentId }, select: { status: true } } } }),
      this.db.assessment.findMany({ where: { classId: s.classId ?? '00000000-0000-0000-0000-000000000000', published: true, opensAt: { lte: now }, closesAt: { gt: now }, attempts: { none: { studentId } } }, orderBy: { closesAt: 'asc' }, select: { title: true, closesAt: true, subject: { select: { name: true } } } }),
    ]);
    const marked = [...lessons, ...office].flatMap((l) => l.attendance[0]?.status ?? []).filter((m) => m !== 'EXCUSED');
    const came = marked.filter((m) => m !== 'ABSENT').length;
    const visible = (t: (typeof tests)[number]) => t.status === 'GRADED' && (t.assessment.release === 'IMMEDIATE' || t.assessment.released || (t.assessment.release === 'AFTER_CLOSE' && t.assessment.closesAt < now));
    const scores = tests.filter(visible).flatMap((t) => t.percentage ?? []);
    const paid = payments.reduce((a, p) => a + p.amount, 0);
    return {
      facts: [
        { label: 'Lessons finished', value: String(finished.length) }, { label: 'Videos still in progress', value: String(watched) }, { label: 'Classes attended', value: marked.length ? `${came} of ${marked.length}` : 'None marked' },
        { label: 'Tests taken', value: String(tests.length) }, { label: 'Average mark', value: scores.length ? `${Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)}%` : 'None yet' },
        ...(money ? [{ label: 'Payments confirmed', value: `${francs(paid)} RWF` }] : []),
      ],
      tables: [
        { title: 'Lessons finished', columns: ['Subject', 'Lesson', 'Finished'], rows: finished.slice(0, SHOWN).map((f) => [f.material.subject.name, f.material.title, dayTime(f.completedAt!)]), empty: 'No lesson was finished this week.' },
        {
          title: 'Classes', columns: ['When', 'Class', 'Attendance'], empty: 'No class was planned this week.',
          rows: [
            ...lessons.map((l) => ({ at: l.startsAt, name: l.subject.name, mark: l.status === 'CANCELLED' ? 'Cancelled' : MARK[l.attendance[0]?.status ?? ''] })),
            ...office.map((o) => ({ at: o.startsAt, name: `${o.title} (at the office)`, mark: MARK[o.attendance[0]?.status ?? ''] })),
          ].sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, SHOWN).map((l) => [dayTime(l.at), l.name, l.mark ?? (l.at > now ? 'Still to come' : 'Not marked')]),
        },
        { title: 'Tests and exams', columns: ['Subject', 'Test', 'Mark'], rows: tests.slice(0, SHOWN).map((t) => [t.assessment.subject.name, t.assessment.title, visible(t) ? `${t.marks ?? 0} / ${t.maxMarks ?? 0} (${Math.round(t.percentage ?? 0)}%)` : 'Not published yet']), empty: 'No test was taken this week.' },
        ...(window.lt > now && window.gte <= now ? [{ title: 'Open now and not taken yet', columns: ['Subject', 'Test', 'Closes'], rows: waiting.slice(0, SHOWN).map((w) => [w.subject.name, w.title, dayTime(w.closesAt)]), empty: 'Nothing is waiting for you.' }] : []),
      ],
    };
  }

  private async teacher(teacherId: string, schoolId: string | null, window: Window): Promise<Content> {
    const now = new Date();
    const [lessons, files, published, tests, graded, waiting] = await Promise.all([
      this.db.lesson.findMany({ where: { teacherId, startsAt: window }, orderBy: { startsAt: 'asc' }, select: { startsAt: true, status: true, subject: { select: { name: true } }, class: { select: { name: true } }, attendance: { select: { status: true } } } }),
      this.db.materialVersion.findMany({ where: { createdAt: window, material: { authorId: teacherId } }, orderBy: { createdAt: 'asc' }, select: { status: true, material: { select: { title: true, kind: true, subject: { select: { name: true } } } } } }),
      this.db.materialVersion.count({ where: { status: 'APPROVED', reviewedAt: window, material: { authorId: teacherId } } }),
      this.db.assessment.findMany({ where: { authorId: teacherId, published: true, attempts: { some: { submittedAt: window } } }, select: { title: true, subject: { select: { name: true } }, attempts: { where: { submittedAt: window }, select: { status: true, percentage: true, passed: true } } } }),
      this.db.answer.findMany({ where: { gradedById: teacherId, savedAt: window }, distinct: ['attemptId'], select: { attemptId: true } }),
      this.db.attempt.count({ where: { status: 'PENDING_GRADING', assessment: { authorId: teacherId } } }),
    ]);
    const marks = lessons.flatMap((l) => l.attendance).filter((a) => a.status !== 'EXCUSED');
    const held = lessons.filter((l) => l.status === 'HELD').length;
    const STATUS: Record<string, string> = { DRAFT: 'Not sent yet', SUBMITTED: 'Waiting for approval', APPROVED: 'Published', REJECTED: 'To be corrected' };
    return {
      facts: [
        { label: 'Classes held', value: `${held} of ${lessons.filter((l) => l.status !== 'CANCELLED').length}` }, { label: 'Student attendance', value: percent(marks.filter((m) => m.status !== 'ABSENT').length, marks.length) }, { label: 'Files uploaded', value: String(files.length) },
        { label: 'Lessons published', value: String(published) }, { label: 'Papers marked by hand', value: String(graded.length) }, { label: 'Papers waiting now', value: String(waiting) },
      ],
      tables: [
        { title: 'Classes', columns: ['When', 'Subject and class', 'Attendance'], rows: lessons.slice(0, SHOWN).map((l) => [dayTime(l.startsAt), `${l.subject.name}, ${l.class.name}`, l.status === 'CANCELLED' ? 'Cancelled' : l.attendance.length ? `${l.attendance.filter((a) => a.status !== 'ABSENT' && a.status !== 'EXCUSED').length} of ${l.attendance.length}` : l.startsAt > now ? 'Still to come' : 'Not marked']), empty: 'No class was planned this week.' },
        { title: 'Videos and materials', columns: ['Subject', 'Title', 'Status'], rows: files.slice(0, SHOWN).map((f) => [f.material.subject.name, f.material.title, STATUS[f.status] ?? f.status]), empty: 'Nothing was uploaded this week.' },
        {
          title: 'Tests and exams', columns: ['Subject', 'Test', 'Taken', 'Passed'], empty: 'No student took one of your tests this week.',
          rows: tests.slice(0, SHOWN).map((t) => { const done = t.attempts.filter((a) => a.status === 'GRADED'); return [t.subject.name, t.title, String(t.attempts.length), percent(done.filter((a) => a.passed).length, done.length)]; }),
        },
      ],
    };
  }

  private async staff(person: Person, window: Window): Promise<Content> {
    const can = (p: Permission) => person.permissions.has(p);
    const school = person.schoolId ? { schoolId: person.schoolId } : {};
    const facts: Content['facts'] = [];
    const tables: Content['tables'] = [];
    if (can('applications.review')) {
      const [received, decided] = await Promise.all([
        this.db.application.findMany({ where: { ...school, submittedAt: window }, select: { status: true, combination: { select: { code: true, name: true } } } }),
        this.db.application.count({ where: { ...school, decidedAt: window, status: { in: ['APPROVED', 'REJECTED'] } } }),
      ]);
      facts.push({ label: 'Applications received', value: String(received.length) }, { label: 'Applications decided', value: String(decided) });
      const courses = Map.groupBy(received, (r) => (r.combination ? `${r.combination.name} (${r.combination.code})` : 'No course'));
      tables.push({ title: 'Applications by course', columns: ['Course', 'Received', 'Still waiting'], rows: [...courses].slice(0, SHOWN).map(([name, list]) => [name, String(list.length), String(list.filter((a) => a.status === 'SUBMITTED').length)]), empty: 'No application came in this week.' });
    }
    if (can('students.view')) facts.push({ label: 'New registered students', value: String(await this.db.student.count({ where: { ...school, registeredAt: window } })) });
    if (can('finance.totals') || can('finance.view')) {
      const [payments, waiting] = await Promise.all([
        this.db.ledgerEntry.findMany({ where: { kind: 'PAYMENT', createdAt: window, reversedBy: null, student: school }, select: { amount: true, channel: true } }),
        this.db.paymentClaim.count({ where: { status: 'PENDING', student: school } }),
      ]);
      facts.push({ label: 'Payments confirmed', value: `${francs(payments.reduce((a, p) => a + p.amount, 0))} RWF` }, { label: 'Payments waiting now', value: String(waiting) });
      tables.push({ title: 'Payments confirmed', columns: ['Paid by', 'Payments', 'Amount'], rows: [...Map.groupBy(payments, (p) => p.channel ?? '')].map(([c, list]) => [CHANNEL_NAMES[c] ?? c, String(list.length), `${francs(list.reduce((a, p) => a + p.amount, 0))} RWF`]), empty: 'No payment was confirmed this week.' });
    }
    if (can('attendance.view')) {
      const [lessons, marks] = await Promise.all([
        this.db.lesson.findMany({ where: { class: school, startsAt: window }, select: { status: true, class: { select: { name: true } }, attendance: { select: { status: true } } } }),
        this.db.officeAttendance.findMany({ where: { officeClass: { ...school, startsAt: window } }, select: { status: true } }),
      ]);
      const all = [...lessons.flatMap((l) => l.attendance), ...marks].filter((a) => a.status !== 'EXCUSED');
      facts.push({ label: 'Classes held', value: `${lessons.filter((l) => l.status === 'HELD').length} of ${lessons.filter((l) => l.status !== 'CANCELLED').length}` }, { label: 'Attendance', value: percent(all.filter((a) => a.status !== 'ABSENT').length, all.length) });
      tables.push({
        title: 'Attendance by class', columns: ['Class', 'Held', 'Attendance'], empty: 'No class was planned this week.',
        rows: [...Map.groupBy(lessons, (l) => l.class.name)].slice(0, SHOWN).map(([name, list]) => { const a = list.flatMap((l) => l.attendance).filter((x) => x.status !== 'EXCUSED'); return [name, `${list.filter((l) => l.status === 'HELD').length} of ${list.filter((l) => l.status !== 'CANCELLED').length}`, percent(a.filter((x) => x.status !== 'ABSENT').length, a.length)]; }),
      });
    }
    if (can('content.approve')) {
      const [done, waiting] = await Promise.all([
        this.db.materialVersion.count({ where: { status: 'APPROVED', reviewedAt: window, material: school } }),
        this.db.materialVersion.count({ where: { status: 'SUBMITTED', material: school } }),
      ]);
      facts.push({ label: 'Lessons published', value: String(done) }, { label: 'Lessons to approve now', value: String(waiting) });
    }
    if (can('marks.view')) {
      const attempts = await this.db.attempt.findMany({ where: { status: 'GRADED', submittedAt: window, assessment: school }, select: { percentage: true, passed: true, assessment: { select: { subject: { select: { name: true } } } } } });
      facts.push({ label: 'Tests taken', value: String(attempts.length) });
      tables.push({
        title: 'Results by subject', columns: ['Subject', 'Tests taken', 'Average', 'Passed'], empty: 'No test was taken this week.',
        rows: [...Map.groupBy(attempts, (a) => a.assessment.subject.name)].map(([name, list]) => [name, String(list.length), `${Math.round(list.reduce((s, a) => s + (a.percentage ?? 0), 0) / list.length)}%`, percent(list.filter((a) => a.passed).length, list.length)]),
      });
    }
    if (can('certificates.manage')) facts.push({ label: 'Certificates issued', value: String(await this.db.certificate.count({ where: { issuedAt: window, withdrawnAt: null, student: school } })) });
    return { facts, tables };
  }

  /** Permissions of someone else, for the Monday message. */
  async person(userId: string): Promise<Person> {
    const u = await this.db.user.findUniqueOrThrow({ where: { id: userId }, include: { student: { select: { id: true } } } });
    return { id: u.id, fullName: u.fullName, role: u.role, schoolId: u.schoolId, permissions: permissionsFor(u.role, await this.settings.get('roles.permissions')), studentId: u.student?.id ?? null };
  }
}

@Controller('weekly-reports')
export class WeeklyController {
  constructor(private readonly db: Db, private readonly weekly: Weekly, private readonly settings: Settings) {}

  private week(value: string): string {
    const week = monday(parse(isoDate, value));
    if (week > kigaliToday()) throw new BadRequestException('This week has not started yet');
    return week;
  }

  /** The person's own report, or that of a student of their school. */
  private async subject(me: CurrentUser, studentId: string | undefined): Promise<{ person: Person; money: boolean }> {
    if (!studentId) return { person: me, money: true };
    if (!me.permissions.has('students.records')) throw new ForbiddenException('Your account is not allowed to do this');
    const s = await this.db.student.findFirst({ where: { id: parse(uuid, studentId), ...inSchool(me) }, include: { user: true } });
    if (!s) throw new NotFoundException('Student not found');
    return { person: { id: s.userId, fullName: s.user.fullName, role: 'STUDENT', schoolId: null, permissions: new Set(), studentId: s.id }, money: me.permissions.has('finance.view') };
  }

  /** The weeks that can be opened, newest first. */
  @Get()
  async weeks(@Me() me: CurrentUser, @Query('studentId') studentId?: string) {
    const { person } = await this.subject(me, studentId);
    const { createdAt } = await this.db.user.findUniqueOrThrow({ where: { id: person.id }, select: { createdAt: true } });
    // Demo and imported records can be older than the account, so at least eight weeks are offered.
    const first = [monday(kigaliToday(createdAt)), addDays(monday(kigaliToday()), -49)].sort()[0]!;
    const weeks: { week: string; to: string }[] = [];
    for (let w = monday(kigaliToday()); w >= first && weeks.length < 60; w = addDays(w, -7)) weeks.push({ week: w, to: addDays(w, 6) });
    return { name: person.fullName, weeks };
  }

  @Get(':week')
  async one(@Me() me: CurrentUser, @Param('week') week: string, @Query('studentId') studentId?: string) {
    const { person, money } = await this.subject(me, studentId);
    return this.weekly.build(person, this.week(week), { money });
  }

  @Get(':week/pdf')
  async pdf(@Me() me: CurrentUser, @Param('week') value: string, @Query('studentId') studentId: string | undefined, @Res({ passthrough: true }) res: FastifyReply) {
    const { person, money } = await this.subject(me, studentId);
    const week = this.week(value);
    const data = await this.weekly.build(person, week, { money });
    if (studentId) await audit(this.db, me, 'weekly_report.downloaded', 'User', person.id, { week });
    res.header('content-disposition', disposition('attachment', `weekly-report-${week}.pdf`));
    return new StreamableFile(await weeklyPdf(await this.settings.all(), data), { type: 'application/pdf' });
  }
}
