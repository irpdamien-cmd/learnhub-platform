import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, Patch, Post, Put, Query, Req, Res, StreamableFile } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { currentAgreement } from './agreements.js';
import { Me, Need } from './auth.js';
import { addDays, audit, type CurrentUser, Db, formatKigali, inSchool, kigaliTime, kigaliToday, nextNumber, parse, text, uuid } from './common.js';
import { Finance, francs } from './finance.js';
import type { Prisma } from './generated/prisma/client.js';
import { Notifier } from './notifications.js';
import { agreementPdf, type CertificateData, certificatePdf, registrationPdf, reportPdf, weeklyPdf } from './pdf.js';
import { Settings } from './settings.js';
import { disposition, DOCX, PPTX, Storage, XLSX } from './storage.js';

const NOBODY = '00000000-0000-0000-0000-000000000000';
const DOCUMENT_KINDS = z.enum(['POLICY', 'PROCEDURE', 'TEMPLATE', 'CONTRACT', 'OTHER']);
const longDate = (d: Date) => formatKigali(d, { dateStyle: 'long' });

// ── Documents: policies, manuals, templates ──

@Controller('documents')
export class DocumentsController {
  constructor(private readonly db: Db, private readonly storage: Storage, private readonly settings: Settings, private readonly notifier: Notifier) {}

  /** The Main Administrator sees everything, office staff what is meant for staff, and anyone what was shared with them. */
  private visible(me: CurrentUser): Prisma.OfficeDocumentWhereInput {
    if (me.permissions.has('documents.manage')) return {};
    const shared = { shares: { some: { userId: me.id } } };
    return { archived: false, ...(me.permissions.has('documents.view') ? { OR: [{ forStaff: true }, shared] } : shared) };
  }

  @Get()
  async list(@Me() me: CurrentUser) {
    const manage = me.permissions.has('documents.manage');
    const rows = await this.db.officeDocument.findMany({
      where: this.visible(me), orderBy: [{ archived: 'asc' }, { kind: 'asc' }, { title: 'asc' }], take: 500,
      select: {
        id: true, kind: true, title: true, description: true, forStaff: true, archived: true, fileName: true, mime: true, size: true, createdAt: true,
        shares: { where: manage ? {} : { userId: me.id }, select: { sharedAt: true, user: { select: { id: true, fullName: true, role: true } } }, orderBy: { sharedAt: 'desc' } },
      },
    });
    // Other people's names are shown only to the person who shares.
    return rows.map(({ shares, ...d }) => ({ ...d, sharedWithMe: shares.some((s) => s.user.id === me.id), shares: manage ? shares : [] }));
  }

  @Need('documents.manage') @Post()
  async add(@Me() me: CurrentUser, @Req() req: FastifyRequest) {
    const fields: Record<string, unknown> = {};
    let file: Awaited<ReturnType<Storage['save']>> | null = null;
    for await (const part of req.parts({ limits: { files: 1 } })) {
      if (part.type === 'file') file = await this.storage.save('office', part, ['application/pdf', DOCX, PPTX, XLSX, 'image/png', 'image/jpeg'], 25 * 1048576);
      else fields[part.fieldname] = part.value;
    }
    const saved = file;
    if (!saved) throw new BadRequestException('Choose a file');
    try {
      const input = parse(z.object({ title: text(150), kind: DOCUMENT_KINDS, description: z.string().trim().max(500).optional(), forStaff: z.enum(['true', 'false']).default('true').transform((v) => v === 'true') }), fields);
      return await this.db.$transaction(async (tx) => {
        const { key, ...meta } = saved;
        const doc = await tx.officeDocument.create({ data: { ...input, description: input.description || null, ...meta, storageKey: key, uploadedById: me.id } });
        await audit(tx, me, 'document.added', 'OfficeDocument', doc.id, { title: doc.title, forStaff: doc.forStaff });
        return { id: doc.id };
      });
    } catch (error) {
      await this.storage.remove(saved.key);
      throw error;
    }
  }

  @Need('documents.manage') @Patch(':id')
  async edit(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const input = parse(z.object({ title: text(150).optional(), kind: DOCUMENT_KINDS.optional(), forStaff: z.boolean().optional(), archived: z.boolean().optional() }).strict(), body);
    const data = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
    await this.db.$transaction(async (tx) => {
      await tx.officeDocument.update({ where: { id: parse(uuid, id) }, data });
      await audit(tx, me, 'document.changed', 'OfficeDocument', id, data as Record<string, string | boolean>);
    });
    return { ok: true };
  }

  @Need('documents.manage') @Get('people')
  people(@Query('q') q = '') {
    return this.db.user.findMany({
      where: { status: 'ACTIVE', ...(q ? { OR: [{ fullName: { contains: q, mode: 'insensitive' } }, { email: { contains: q, mode: 'insensitive' } }, { student: { registrationNumber: { contains: q, mode: 'insensitive' } } }] } : { role: { not: 'STUDENT' } }) },
      orderBy: { fullName: 'asc' }, take: 50, select: { id: true, fullName: true, role: true, school: { select: { name: true } }, student: { select: { registrationNumber: true } } },
    });
  }

  @Need('documents.manage') @Post(':id/share') @HttpCode(200)
  async share(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const { userIds } = parse(z.object({ userIds: z.array(uuid).min(1, 'Choose a person').max(200) }), body);
    const doc = await this.db.officeDocument.findUnique({ where: { id: parse(uuid, id) } });
    if (!doc) throw new NotFoundException('Document not found');
    if (doc.archived) throw new ConflictException('This document is archived');
    return this.db.$transaction(async (tx) => {
      const rows = await tx.officeDocumentShare.createManyAndReturn({ data: userIds.map((userId) => ({ documentId: doc.id, userId, sharedById: me.id })), skipDuplicates: true });
      for (const { userId } of rows) await this.notifier.send(tx, userId, 'document.shared', { title: doc.title }, `document:${doc.id}:${userId}:${Date.now()}`);
      await audit(tx, me, 'document.shared', 'OfficeDocument', doc.id, { with: rows.map((r) => r.userId) });
      return { shared: rows.length };
    });
  }

  @Need('documents.manage') @Post(':id/unshare') @HttpCode(200)
  async unshare(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const { userId } = parse(z.object({ userId: uuid }), body);
    const { count } = await this.db.officeDocumentShare.deleteMany({ where: { documentId: parse(uuid, id), userId } });
    if (!count) throw new NotFoundException('It was not shared with this person');
    await audit(this.db, me, 'document.unshared', 'OfficeDocument', id, { with: userId });
    return { ok: true };
  }

  @Get(':id/file')
  async file(@Me() me: CurrentUser, @Param('id') id: string, @Query('download') download: string | undefined, @Res({ passthrough: true }) res: FastifyReply) {
    const doc = await this.db.officeDocument.findFirst({ where: { AND: [{ id: parse(uuid, id) }, this.visible(me)] } });
    if (!doc) throw new NotFoundException('Document not found');
    await audit(this.db, me, 'document.read', 'OfficeDocument', doc.id);
    // Only files a browser can show safely are opened in the page.
    const show = !download && ['application/pdf', 'image/png', 'image/jpeg'].includes(doc.mime);
    res.header('content-disposition', disposition(show ? 'inline' : 'attachment', doc.fileName));
    return new StreamableFile(this.storage.read(doc.storageKey), { type: doc.mime });
  }

  /** What the automatic papers look like, filled with sample words instead of a real person. */
  @Need('documents.view', 'documents.manage') @Get('samples/:name')
  async sample(@Param('name') name: string, @Res({ passthrough: true }) res: FastifyReply) {
    const institution = await this.settings.all();
    const dots = '..............................';
    const makers: Record<string, () => Promise<Buffer>> = {
      'registration-form': () => registrationPdf({
        institution, photo: null, title: 'Student registration form', footer: 'Blank form. The platform fills it in from the application of each student.',
        sections: [
          ['Personal identification', ['Full name', 'Date of birth', 'Gender', 'Nationality', 'National ID number']],
          ['Address and contact', ['Mobile number', 'Other number', 'Email', 'Province', 'District', 'Sector', 'Cell', 'Village']],
          ['Parent or guardian', ['Name', 'Relationship', 'Address', 'Mobile number', 'Other number', 'Email']],
          ['School background', ['Previous school', 'Highest level', 'O-Level finished', 'O-Level index', 'National exam year', 'Private candidate']],
          ['Learning details', ['Student ID', 'School', 'Course', 'Programme', 'Applied on', 'Registered on']],
        ].map(([title, items]) => ({ title: title as string, items: (items as string[]).map((i) => [i, dots] as [string, string]) })),
      }),
      'school-report': () => reportPdf({
        institution, photo: null, kind: 'END_OF_TERM', school: 'Sample school', student: 'Sample Student', registrationNumber: 'LH/0000/0000', year: 'Sample year', term: 1, combination: 'Sample course', className: 'Sample class',
        subjects: ['Subject one', 'Subject two', 'Subject three'].map((s) => ({ name: s, parts: [], percentage: null, grade: null, remark: null })),
        average: null, position: null, attendance: { attended: 0, total: 0, percentage: null }, improve: [], headComment: null, approvedBy: null, approvedOn: null, notes: ['Sample. Marks arrive here from tests and exams.'],
      }),
      certificate: () => certificatePdf(institution, { kind: 'YEAR', student: 'Sample Student', registrationNumber: 'LH/0000/0000', school: 'Sample school', course: 'Sample Course', subjects: ['Subject one', 'Subject two', 'Subject three'], period: 'sample', started: null, completed: 'sample date', average: null, lessons: 0, tests: 0, headName: null }, 'CERT-0000-00000', 'sample', 'SAMPLE'),
      'weekly-report': () => weeklyPdf(institution, { title: 'Weekly report', name: 'Sample person', role: 'Sample role', period: 'Monday to Sunday', facts: [{ label: 'Lessons finished', value: '0' }, { label: 'Classes attended', value: '0' }, { label: 'Tests taken', value: '0' }], tables: [{ title: 'Classes this week', columns: ['Day', 'Subject', 'Attendance'], rows: [], empty: 'The classes of the week are listed here.' }] }),
      agreement: async () => {
        const a = await this.db.agreement.findFirst({ where: { audience: 'STUDENT' }, orderBy: { version: 'desc' } });
        if (!a) throw new NotFoundException();
        return agreementPdf({ institution, title: a.title, version: a.version, body: a.body, signed: null });
      },
    };
    const make = Object.hasOwn(makers, name) ? makers[name] : undefined;
    if (!make) throw new NotFoundException('Template not found');
    res.header('content-disposition', disposition('attachment', `${name}-sample.pdf`));
    return new StreamableFile(await make(), { type: 'application/pdf' });
  }
}

// ── Certificates ──

@Controller('certificates')
export class CertificatesController {
  constructor(private readonly db: Db, private readonly finance: Finance, private readonly settings: Settings, private readonly notifier: Notifier) {}

  private async student(me: CurrentUser, id: string) {
    const s = await this.db.student.findFirst({
      where: { id: parse(uuid, id), ...inSchool(me), registrationNumber: { not: null } },
      include: { user: { select: { id: true, role: true, fullName: true } }, school: true, class: { include: { year: true } }, combination: { include: { subjects: { include: { subject: true } } } }, reports: { where: { status: 'APPROVED', kind: 'END_OF_TERM' }, include: { term: true } } },
    });
    if (!s) throw new NotFoundException('Registered student not found');
    return s;
  }

  /** What stands between this student and a certificate. Money is never waived here; the rest can be explained. */
  private async checks(s: Awaited<ReturnType<CertificatesController['student']>>, kind: 'YEAR' | 'COURSE') {
    const account = await this.finance.summary(this.db, s.id);
    const balance = Math.max(0, account.balance) + account.sessionsDue;
    const agreement = await currentAgreement(this.db, s.user);
    const year = s.class?.year ?? (await this.db.academicYear.findFirst({ where: { current: true } }));
    const last = year ? await this.db.term.findFirst({ where: { yearId: year.id }, orderBy: { number: 'desc' } }) : null;
    const problems: string[] = [];
    if (kind === 'YEAR') {
      if (!s.reports.some((r) => r.termId === last?.id)) problems.push('The report of the last term is not approved yet');
    } else if (!s.reports.length) problems.push('No end-of-term report is approved yet');
    if (agreement && !agreement.signature) problems.push('The student has not signed the agreement yet');
    return { year, blocked: balance > 0 ? `${francs(balance)} RWF is still to be paid` : null, problems };
  }

  @Need('certificates.manage') @Get('students/:id')
  async ready(@Me() me: CurrentUser, @Param('id') id: string) {
    const s = await this.student(me, id);
    const [year, course] = [await this.checks(s, 'YEAR'), await this.checks(s, 'COURSE')];
    return {
      student: { id: s.id, name: s.user.fullName, registrationNumber: s.registrationNumber, course: s.combination.name, year: year.year?.name ?? null },
      blocked: year.blocked, YEAR: year.problems, COURSE: course.problems,
    };
  }

  @Need('certificates.manage') @Get()
  list(@Me() me: CurrentUser, @Query('q') q = '') {
    return this.db.certificate.findMany({
      where: { student: { ...inSchool(me), ...(q ? { OR: [{ registrationNumber: { contains: q, mode: 'insensitive' } }, { user: { fullName: { contains: q, mode: 'insensitive' } } }] } : {}) } },
      orderBy: { issuedAt: 'desc' }, take: 300,
      select: { id: true, number: true, kind: true, data: true, issuedAt: true, withdrawnAt: true, withdrawNote: true, student: { select: { id: true, registrationNumber: true, user: { select: { fullName: true } }, school: { select: { name: true } } } } },
    });
  }

  @Need('certificates.manage') @Post()
  async issue(@Me() me: CurrentUser, @Body() body: unknown) {
    const input = parse(z.object({ studentId: uuid, kind: z.enum(['YEAR', 'COURSE']), completed: z.literal(true, 'Confirm that the student has completed'), reason: text(500).optional() }), body);
    const s = await this.student(me, input.studentId);
    const { year, blocked, problems } = await this.checks(s, input.kind);
    if (blocked) throw new ConflictException(`A certificate needs full payment. ${blocked}.`);
    if (input.kind === 'YEAR' && !year) throw new ConflictException('Add the academic year first');
    if (problems.length && !input.reason) throw new BadRequestException({ message: 'Some checks did not pass. Give a reason to issue it anyway.', problems });

    const today = new Date(kigaliToday());
    const ended = input.kind === 'YEAR' && year!.endsOn < today ? year!.endsOn : today;
    const reports = input.kind === 'YEAR' ? s.reports.filter((r) => r.term.yearId === year!.id) : s.reports;
    const averages = reports.flatMap((r) => (r.data as { average?: number | null }).average ?? []);
    const [lessons, tests, heads] = await Promise.all([
      this.db.lessonProgress.count({ where: { studentId: s.id, completedAt: { not: null } } }),
      this.db.attempt.findMany({ where: { studentId: s.id, status: 'GRADED' }, distinct: ['assessmentId'], select: { assessmentId: true } }),
      this.db.user.findMany({ where: { schoolId: s.schoolId, role: 'HEAD_OF_SCHOOL', status: 'ACTIVE' }, select: { fullName: true }, take: 2 }),
    ]);
    const data: CertificateData = {
      kind: input.kind, student: s.user.fullName, registrationNumber: s.registrationNumber!, school: s.school.name, course: s.combination.name, subjects: s.combination.kind === 'TVET' || s.combination.kind === 'PROFESSIONAL' ? s.combination.subjects.map((x) => x.subject.name) : [],
      period: input.kind === 'YEAR' ? year!.name : s.combination.name, started: s.registeredAt && s.registeredAt < ended ? longDate(s.registeredAt) : null, completed: longDate(ended),
      average: averages.length ? Math.round((averages.reduce((a, b) => a + b, 0) / averages.length) * 10) / 10 : null, lessons, tests: tests.length, headName: heads.length === 1 ? heads[0]!.fullName : null,
    };
    return this.db.$transaction(async (tx) => {
      const now = kigaliToday().slice(0, 4);
      const certificate = await tx.certificate.create({ data: { number: `CERT-${now}-${String(await nextNumber(tx, `certificate:${now}`)).padStart(5, '0')}`, studentId: s.id, kind: input.kind, data: data as unknown as Prisma.InputJsonObject, issuedById: me.id } });
      await audit(tx, me, 'certificate.issued', 'Certificate', certificate.id, { number: certificate.number, kind: input.kind, reason: input.reason ?? null, problems });
      await this.notifier.send(tx, s.user.id, 'certificate.ready', { course: s.combination.name }, `certificate:${certificate.id}`);
      return { id: certificate.id, number: certificate.number };
    });
  }

  @Need('certificates.manage') @Post(':id/withdraw') @HttpCode(200)
  async withdraw(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const { note } = parse(z.object({ note: text(500) }), body);
    return this.db.$transaction(async (tx) => {
      const { count } = await tx.certificate.updateMany({ where: { id: parse(uuid, id), withdrawnAt: null, student: inSchool(me) }, data: { withdrawnAt: new Date(), withdrawNote: note } });
      if (!count) throw new NotFoundException('Certificate not found');
      await audit(tx, me, 'certificate.withdrawn', 'Certificate', id, { note });
      return { ok: true };
    });
  }

  @Need('learn') @Get('mine')
  async mine(@Me() me: CurrentUser) {
    if (!me.studentId) return [];
    return this.db.certificate.findMany({ where: { studentId: me.studentId, withdrawnAt: null }, orderBy: { issuedAt: 'desc' }, select: { id: true, number: true, kind: true, data: true, issuedAt: true } });
  }

  /** Student affairs downloads it. The student sees it on the screen. */
  @Need('learn', 'certificates.manage') @Get(':id/pdf')
  async pdf(@Me() me: CurrentUser, @Param('id') id: string, @Query('download') download: string | undefined, @Res({ passthrough: true }) res: FastifyReply) {
    const staff = me.permissions.has('certificates.manage');
    const c = await this.db.certificate.findFirst({ where: { id: parse(uuid, id), ...(staff ? { student: inSchool(me) } : { studentId: me.studentId ?? NOBODY, withdrawnAt: null }) } });
    if (!c) throw new NotFoundException('Certificate not found');
    if (download && !staff) throw new ForbiddenException('Student Affairs gives the printed certificate');
    if (download) await audit(this.db, me, 'certificate.downloaded', 'Certificate', c.id);
    const file = await certificatePdf(await this.settings.all(), c.data as unknown as CertificateData, c.number, longDate(c.issuedAt), c.withdrawnAt ? 'WITHDRAWN' : undefined);
    res.header('content-disposition', disposition(download ? 'attachment' : 'inline', `${c.number}.pdf`));
    return new StreamableFile(file, { type: 'application/pdf' });
  }
}

// ── Monthly class at the office ──

/** The same weekday of the month in later months, such as every first Saturday. */
export function monthlyDates(first: string, months: number): string[] {
  const [y, m, d] = first.split('-').map(Number) as [number, number, number];
  const weekday = new Date(`${first}T00:00:00Z`).getUTCDay();
  const nth = Math.ceil(d / 7);
  return Array.from({ length: months }, (_, i) => {
    const start = new Date(Date.UTC(y, m - 1 + i, 1));
    const day = 1 + ((weekday - start.getUTCDay() + 7) % 7) + (nth - 1) * 7;
    const last = new Date(Date.UTC(y, m + i, 0)).getUTCDate();
    return new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), day > last ? day - 7 : day)).toISOString().slice(0, 10);
  });
}

const minute = z.number().int().min(0).max(1440);

@Controller('office-classes')
export class OfficeClassController {
  constructor(private readonly db: Db, private readonly notifier: Notifier) {}

  private async school(me: CurrentUser): Promise<{ schoolId?: string }> {
    if (me.role !== 'STUDENT') return inSchool(me);
    const student = me.studentId ? await this.db.student.findUnique({ where: { id: me.studentId } }) : null;
    return { schoolId: student?.status === 'ACTIVE' ? student.schoolId : NOBODY };
  }

  private async find(me: CurrentUser, id: string) {
    const row = await this.db.officeClass.findFirst({ where: { id: parse(uuid, id), ...inSchool(me) } });
    if (!row) throw new NotFoundException('Class not found');
    return row;
  }

  @Get()
  async list(@Me() me: CurrentUser) {
    const rows = await this.db.officeClass.findMany({
      where: { ...(await this.school(me)), endsAt: { gt: new Date(Date.now() - 120 * 86_400_000) } }, orderBy: { startsAt: 'asc' }, take: 100,
      select: {
        id: true, title: true, place: true, note: true, startsAt: true, endsAt: true, cancelledAt: true, school: { select: { name: true } },
        attendance: { where: me.role === 'STUDENT' ? { studentId: me.studentId ?? NOBODY } : {}, select: { status: true } },
      },
    });
    return rows.map(({ attendance, ...r }) => ({ ...r, mine: me.role === 'STUDENT' ? (attendance[0]?.status ?? null) : null, came: me.role === 'STUDENT' ? null : attendance.filter((a) => a.status !== 'ABSENT' && a.status !== 'EXCUSED').length, marked: me.role === 'STUDENT' ? null : attendance.length }));
  }

  @Need('calendar.manage') @Post()
  async add(@Me() me: CurrentUser, @Body() body: unknown) {
    const input = parse(z.object({ schoolId: uuid.optional(), title: text(150), place: text(200), note: text(500).optional(), date: z.iso.date(), start: minute, end: minute, months: z.number().int().min(1).max(12).default(1) })
      .refine((c) => c.start < c.end, { path: ['end'], message: 'The end time must be after the start time' }), body);
    const schoolId = me.schoolId ?? input.schoolId;
    if (!schoolId) throw new BadRequestException('Choose a school');
    if (input.date < kigaliToday()) throw new BadRequestException('Choose a date from today on');
    const dates = monthlyDates(input.date, input.months);
    return this.db.$transaction(async (tx) => {
      const rows = await tx.officeClass.createManyAndReturn({ data: dates.map((d) => ({ schoolId, title: input.title, place: input.place, note: input.note ?? null, startsAt: kigaliTime(d, input.start), endsAt: kigaliTime(d, input.end), createdById: me.id })) });
      const people = await tx.user.findMany({ where: { status: 'ACTIVE', OR: [{ role: { in: ['TEACHER', 'HEAD_OF_SCHOOL'] }, schoolId }, { student: { schoolId, status: 'ACTIVE' } }] }, select: { id: true } });
      await this.notifier.send(tx, people.map((p) => p.id), 'office.planned', { title: input.title, place: input.place, dates: rows.map((r) => formatKigali(r.startsAt, { dateStyle: 'full', timeStyle: 'short' })).join('\n') }, `office-planned:${rows[0]!.id}`);
      await audit(tx, me, 'office_class.created', 'OfficeClass', rows[0]!.id, { dates, place: input.place });
      return { created: rows.length, dates };
    });
  }

  @Need('calendar.manage') @Post(':id/cancel') @HttpCode(200)
  async cancel(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const { note } = parse(z.object({ note: text(300) }), body);
    const row = await this.find(me, id);
    if (row.startsAt < new Date()) throw new ConflictException('This class already took place');
    return this.db.$transaction(async (tx) => {
      const { count } = await tx.officeClass.updateMany({ where: { id: row.id, cancelledAt: null }, data: { cancelledAt: new Date(), note } });
      if (!count) throw new ConflictException('This class is already cancelled');
      const people = await tx.user.findMany({ where: { status: 'ACTIVE', OR: [{ role: { in: ['TEACHER', 'HEAD_OF_SCHOOL'] }, schoolId: row.schoolId }, { student: { schoolId: row.schoolId, status: 'ACTIVE' } }] }, select: { id: true } });
      await this.notifier.send(tx, people.map((p) => p.id), 'office.cancelled', { title: row.title, date: formatKigali(row.startsAt, { dateStyle: 'full' }), note }, `office-cancelled:${row.id}`);
      await audit(tx, me, 'office_class.cancelled', 'OfficeClass', row.id, { note });
      return { ok: true };
    });
  }

  @Need('attendance.record', 'attendance.view', 'calendar.manage') @Get(':id/register')
  async register(@Me() me: CurrentUser, @Param('id') id: string) {
    const row = await this.find(me, id);
    const [students, marks] = await Promise.all([
      this.db.student.findMany({ where: { schoolId: row.schoolId, OR: [{ status: 'ACTIVE' }, { officeAttendance: { some: { officeClassId: row.id } } }] }, orderBy: { user: { fullName: 'asc' } }, take: 2000, select: { id: true, registrationNumber: true, class: { select: { name: true } }, user: { select: { fullName: true } } } }),
      this.db.officeAttendance.findMany({ where: { officeClassId: row.id } }),
    ]);
    const status = new Map(marks.map((m) => [m.studentId, m.status]));
    return {
      id: row.id, title: row.title, place: row.place, startsAt: row.startsAt, endsAt: row.endsAt, cancelledAt: row.cancelledAt,
      students: students.map((s) => ({ id: s.id, name: s.user.fullName, registrationNumber: s.registrationNumber, className: s.class?.name ?? null, status: status.get(s.id) ?? null })),
    };
  }

  @Need('attendance.record', 'calendar.manage') @Put(':id/register')
  async record(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const { marks } = parse(z.object({ marks: z.array(z.object({ studentId: uuid, status: z.enum(['PRESENT', 'ABSENT', 'LATE', 'EXCUSED']) })).min(1).max(2000) }), body);
    const row = await this.find(me, id);
    if (row.cancelledAt) throw new ConflictException('This class was cancelled');
    if (row.startsAt > new Date()) throw new ConflictException('This class has not started yet');
    const known = await this.db.student.count({ where: { id: { in: marks.map((m) => m.studentId) }, schoolId: row.schoolId } });
    if (known !== new Set(marks.map((m) => m.studentId)).size) throw new BadRequestException('A student is not in this school');
    await this.db.$transaction(async (tx) => {
      for (const m of marks) {
        const data = { status: m.status, recordedById: me.id, recordedAt: new Date() };
        await tx.officeAttendance.upsert({ where: { officeClassId_studentId: { officeClassId: row.id, studentId: m.studentId } }, create: { officeClassId: row.id, studentId: m.studentId, ...data }, update: data });
      }
      await audit(tx, me, 'office_attendance.recorded', 'OfficeClass', row.id, { count: marks.length });
    }, { timeout: 30_000 });
    return this.register(me, id);
  }
}

/** Tells everyone two days before the monthly class. Run by the worker. */
export async function remindOfficeClasses(db: Db, notifier: Notifier, now = new Date()): Promise<void> {
  const until = kigaliTime(addDays(kigaliToday(now), 3), 0);
  for (const c of await db.officeClass.findMany({ where: { cancelledAt: null, startsAt: { gt: now, lt: until } } })) {
    const people = await db.user.findMany({ where: { status: 'ACTIVE', OR: [{ role: { in: ['TEACHER', 'HEAD_OF_SCHOOL'] }, schoolId: c.schoolId }, { student: { schoolId: c.schoolId, status: 'ACTIVE' } }] }, select: { id: true } });
    const vars = { title: c.title, place: c.place, date: formatKigali(c.startsAt, { dateStyle: 'full' }), time: formatKigali(c.startsAt, { timeStyle: 'short' }) };
    for (const { id } of people) {
      const key = `office-reminder:${c.id}:${id}`;
      if (await db.notification.findUnique({ where: { dedupeKey: key }, select: { id: true } })) continue;
      await db.$transaction((tx) => notifier.send(tx, id, 'office.reminder', vars, key));
    }
  }
}
