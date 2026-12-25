import {
  BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, NotFoundException, Param, Patch, Post, Query, Req, Res, StreamableFile,
} from '@nestjs/common';
import { checkEligibility } from '@learnhub/rules/admission';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { Me, Need } from './auth.js';
import { audit, type CurrentUser, Db, formatKigali, inSchool, kigaliToday, nextNumber, parse, text, type Tx, uuid } from './common.js';
import { Finance, francs } from './finance.js';
import type { LearnerType } from './generated/prisma/enums.js';
import { COURSE_KINDS, learnerType } from './learners.js';
import { Notifier } from './notifications.js';
import { imageToPdf } from './pdf.js';
import { Settings } from './settings.js';
import { disposition, Storage } from './storage.js';

const phone = z.string().trim().regex(/^\+?[0-9 ]{9,16}$/, 'Enter a valid phone number');
const optional = <T extends z.ZodType>(schema: T) => z.preprocess((v) => (v === '' || v === null ? undefined : v), schema.optional());
const year = z.coerce.number().int().min(1970).max(2100);

// Only private candidates must give their papers. Everyone else may add them now or never.
const personalFor = (type: LearnerType) => z.object({
  fullName: text(120),
  birthDate: z.iso.date('Enter your date of birth').refine((d) => d < kigaliToday(), 'This date is not valid'),
  gender: z.enum(['FEMALE', 'MALE']),
  nationality: text(60),
  idType: optional(z.enum(['NATIONAL_ID', 'PASSPORT'])),
  idNumber: optional(text(30)),
  phone,
  otherPhone: optional(phone),
  province: text(60), district: text(60), sector: text(60), cell: text(60), village: optional(text(60)),
}).superRefine((p, ctx) => {
  const needed = type === 'PRIVATE_CANDIDATE';
  if (!p.idType && (needed || p.idNumber)) ctx.addIssue({ code: 'custom', path: ['idType'], message: needed ? 'Required' : 'Choose which document has this number' });
  if (!p.idNumber && (needed || p.idType)) ctx.addIssue({ code: 'custom', path: ['idNumber'], message: 'Required' });
  if (p.idType === 'NATIONAL_ID' && p.idNumber && !/^\d{16}$/.test(p.idNumber.replace(/\s/g, ''))) {
    ctx.addIssue({ code: 'custom', path: ['idNumber'], message: 'A Rwandan national ID has 16 digits' });
  }
});
const fullGuardian = z.object({ fullName: text(120), relationship: text(40), phone, otherPhone: optional(phone), email: optional(z.email()), address: text(200) });
const guardianFor = (type: LearnerType) => type === 'PROFESSIONAL'
  ? z.object({ fullName: optional(text(120)), relationship: optional(text(40)), phone: optional(phone), otherPhone: optional(phone), email: optional(z.email()), address: optional(text(200)) })
  : fullGuardian;
const candidateAcademic = z.object({
  previousSchool: text(120),
  highestLevel: z.enum(['O_LEVEL', 'A_LEVEL']),
  oLevelYear: year,
  oLevelIndex: optional(text(40)),
  aLevelYear: optional(year),
  aLevelCombination: optional(text(40)),
  aLevelIndex: optional(text(40)),
  examYear: year,
}).superRefine((a, ctx) => {
  if (a.highestLevel === 'A_LEVEL' && !a.aLevelYear) ctx.addIssue({ code: 'custom', path: ['aLevelYear'], message: 'Enter the year you finished A-Level' });
});
const academicFor = (type: LearnerType) => ({
  PRIMARY: z.object({ previousSchool: text(120) }),
  SECONDARY: z.object({ previousSchool: text(120), currentClass: optional(z.enum(['S1', 'S2', 'S3', 'S4', 'S5', 'S6'])), oLevelYear: optional(year), oLevelIndex: optional(text(40)), examYear: optional(year) }),
  PRIVATE_CANDIDATE: candidateAcademic,
  PROFESSIONAL: z.object({ education: optional(text(120)), occupation: optional(text(120)) }),
})[type];

/** The papers this learner must send. A finished A-Level needs its slip as well. */
async function neededDocuments(settings: Settings, type: LearnerType, academic: unknown): Promise<string[]> {
  const list: string[] = [...(await settings.get('admission.documents'))[type]];
  if (type === 'PRIVATE_CANDIDATE' && (academic as { highestLevel?: string }).highestLevel === 'A_LEVEL' && !list.includes('A_LEVEL_RESULT')) list.push('A_LEVEL_RESULT');
  return list;
}

const draft = z.object({
  learnerType: learnerType.optional(),
  schoolId: uuid.optional(), combinationId: uuid.optional(),
  programme: z.enum(['DAY', 'ONLINE', 'WEEKEND', 'EVENING', 'HOME_OUTREACH']).optional(),
  noticeAccepted: z.boolean().optional(),
  /** Some subjects of the course only, for example to repeat one. Empty means all. */
  subjectIds: z.array(uuid).max(20).optional(),
  // Drafts may be incomplete. Full checks run when the student submits.
  personal: z.record(z.string(), z.unknown()).optional(),
  guardian: z.record(z.string(), z.unknown()).optional(),
  academic: z.record(z.string(), z.unknown()).optional(),
}).strict();

const docTypes = z.enum(['NATIONAL_ID', 'PASSPORT', 'PASSPORT_PHOTO', 'O_LEVEL_RESULT', 'A_LEVEL_RESULT', 'PREVIOUS_ACADEMIC', 'OTHER']);
const EDITABLE = ['DRAFT', 'DOCUMENTS_REQUESTED'] as const;
const documentView = { id: true, type: true, fileName: true, mime: true, size: true, status: true, note: true, uploadedAt: true } as const;

@Controller('application')
export class MyApplicationController {
  constructor(
    private readonly db: Db,
    private readonly settings: Settings,
    private readonly storage: Storage,
    private readonly notifier: Notifier,
  ) {}

  private async own(me: CurrentUser) {
    const app = await this.db.application.findUnique({
      where: { userId: me.id },
      include: { documents: { select: documentView, orderBy: { uploadedAt: 'asc' } }, school: { select: { id: true, name: true, kind: true } }, combination: true },
    });
    if (!app) throw new NotFoundException('You have no application');
    return app;
  }

  @Need('learn') @Get()
  async get(@Me() me: CurrentUser) {
    const app = await this.own(me);
    return { ...app, requiredDocuments: app.learnerType ? await neededDocuments(this.settings, app.learnerType, app.academic) : [] };
  }

  @Need('learn') @Patch()
  async save(@Me() me: CurrentUser, @Body() body: unknown) {
    const input = parse(draft, body);
    const app = await this.own(me);
    if (app.status !== 'DRAFT') throw new ConflictException('Your application was already submitted. Contact the school to change it.');
    const type = input.learnerType ?? app.learnerType;
    const { personal: p, guardian: g, academic: a, ...rest } = input;
    const change: Omit<typeof rest, 'combinationId'> & { combinationId?: string | null | undefined } = rest;
    if (input.combinationId) {
      const combination = await this.db.combination.findFirst({ where: { id: input.combinationId, open: true } });
      if (!combination) throw new BadRequestException('This course is not open for applications');
      if (type && !COURSE_KINDS[type].includes(combination.kind)) throw new BadRequestException('This course is for another kind of student. Check your answer to "Who is joining?"');
      // The notice must be read again if the course changes.
      if (input.combinationId !== app.combinationId && input.noticeAccepted === undefined) change.noticeAccepted = false;
      if (input.combinationId !== app.combinationId && input.subjectIds === undefined) change.subjectIds = [];
    } else if (type && app.combination && !COURSE_KINDS[type].includes(app.combination.kind)) {
      // A new answer to "who is joining" takes away a course that does not fit it.
      change.combinationId = null;
      change.noticeAccepted = false;
      change.subjectIds = [];
    }
    if (input.subjectIds?.length) {
      const course = input.combinationId ?? app.combinationId;
      const inCourse = course ? await this.db.combinationSubject.count({ where: { combinationId: course, subjectId: { in: input.subjectIds } } }) : 0;
      if (inCourse !== new Set(input.subjectIds).size) throw new BadRequestException('Choose subjects of your course');
      change.subjectIds = [...new Set(input.subjectIds)];
    }
    if (input.schoolId && !(await this.db.school.findFirst({ where: { id: input.schoolId, active: true } }))) throw new BadRequestException('Choose a school from the list');
    await this.db.application.update({
      where: { id: app.id },
      data: { ...change, ...(p ? { personal: p as object } : {}), ...(g ? { guardian: g as object } : {}), ...(a ? { academic: a as object } : {}) },
    });
    return this.get(me);
  }

  @Need('learn') @Post('documents')
  async upload(@Me() me: CurrentUser, @Query('type') type: string, @Req() req: FastifyRequest) {
    const docType = parse(docTypes, type);
    const app = await this.own(me);
    if (!EDITABLE.includes(app.status as (typeof EDITABLE)[number])) throw new ConflictException('Documents cannot be changed now');
    if (app.documents.length >= 20) throw new BadRequestException('You have reached the limit of 20 files');
    const max = (await this.settings.get('admission.max_file_mb')) * 1048576;
    const part = await req.file({ limits: { fileSize: max, files: 1 } });
    if (!part) throw new BadRequestException('Choose a file');
    const allowed = docType === 'PASSPORT_PHOTO' ? ['image/png', 'image/jpeg'] : ['application/pdf', 'image/png', 'image/jpeg'];
    const saved = await this.storage.save('documents', part, allowed, max);
    const { key, ...file } = saved;
    return this.db.document.create({ data: { applicationId: app.id, type: docType, storageKey: key, ...file }, select: documentView });
  }

  @Need('learn') @Delete('documents/:id') @HttpCode(204)
  async removeDocument(@Me() me: CurrentUser, @Param('id') id: string) {
    const app = await this.own(me);
    const doc = await this.db.document.findFirst({ where: { id: parse(uuid, id), applicationId: app.id } });
    if (!doc) throw new NotFoundException();
    if (!EDITABLE.includes(app.status as (typeof EDITABLE)[number]) || doc.status === 'ACCEPTED') throw new ConflictException('This document can no longer be removed');
    await this.db.document.delete({ where: { id: doc.id } });
    await this.storage.remove(doc.storageKey);
  }

  @Need('learn') @Get('documents/:id')
  async viewDocument(@Me() me: CurrentUser, @Param('id') id: string, @Res({ passthrough: true }) res: FastifyReply) {
    const doc = await this.db.document.findFirst({ where: { id: parse(uuid, id), application: { userId: me.id } } });
    if (!doc) throw new NotFoundException();
    res.header('content-disposition', disposition('inline', doc.fileName));
    return new StreamableFile(this.storage.read(doc.storageKey), { type: doc.mime });
  }

  @Need('learn') @Post('submit') @HttpCode(200)
  async submit(@Me() me: CurrentUser) {
    const app = await this.own(me);
    if (!EDITABLE.includes(app.status as (typeof EDITABLE)[number])) throw new ConflictException('Your application was already submitted');
    const type = app.learnerType;
    if (!type) throw new BadRequestException({ message: 'Please check the highlighted fields', fields: [{ path: 'learnerType', message: 'Tell us who is joining first' }] });
    const data = parse(z.object({
      schoolId: z.string({ error: 'Choose a school' }), combinationId: z.string({ error: 'Choose a course' }), programme: z.string({ error: 'Choose how you want to study' }),
      personal: personalFor(type), guardian: guardianFor(type), academic: academicFor(type),
    }), { ...app, schoolId: app.schoolId ?? undefined, combinationId: app.combinationId ?? undefined, programme: app.programme ?? undefined });
    if (app.combination?.notice && !app.noticeAccepted) throw new BadRequestException('Please read and accept the notice about this course');
    if (!app.combination || !COURSE_KINDS[type].includes(app.combination.kind)) throw new BadRequestException('Choose a course for this kind of student');
    const needed = await neededDocuments(this.settings, type, data.academic);
    const have = new Set<string>(app.documents.filter((d) => d.status !== 'REJECTED').map((d) => d.type));
    if (have.has('PASSPORT')) have.add('NATIONAL_ID');
    const missing = needed.filter((d) => !have.has(d));
    if (missing.length) throw new BadRequestException({ message: 'Some documents are missing', missing });

    return this.db.$transaction(async (tx) => {
      const { count } = await tx.application.updateMany({ where: { id: app.id, status: app.status }, data: { status: 'SUBMITTED', submittedAt: new Date() } });
      if (count === 0) throw new ConflictException('Your application was already submitted');
      const yearNow = kigaliToday().slice(0, 4);
      const reference = app.reference ?? `APP-${yearNow}-${String(await nextNumber(tx, `application:${yearNow}`)).padStart(5, '0')}`;
      await tx.application.update({ where: { id: app.id }, data: { reference, personal: data.personal, guardian: data.guardian, academic: data.academic } });
      await tx.user.update({ where: { id: me.id }, data: { fullName: data.personal.fullName, phone: data.personal.phone } });
      await tx.applicationEvent.create({ data: { applicationId: app.id, actorId: me.id, kind: 'SUBMITTED' } });
      const key = `${app.id}:${Date.now()}`;
      await this.notifier.send(tx, me.id, 'application.submitted', { reference }, `app-submitted:${key}`);
      const officers = await tx.user.findMany({ where: { role: 'STUDENT_AFFAIRS', status: 'ACTIVE', schoolId: data.schoolId }, select: { id: true } });
      await this.notifier.send(tx, officers.map((o) => o.id), 'application.new', { reference, applicant: data.personal.fullName }, `app-new:${key}`);
      return { reference, status: 'SUBMITTED' };
    });
  }
}

@Controller('applications')
export class ApplicationsController {
  constructor(
    private readonly db: Db,
    private readonly settings: Settings,
    private readonly storage: Storage,
    private readonly notifier: Notifier,
    private readonly finance: Finance,
  ) {}

  private async find(me: CurrentUser, id: string) {
    const app = await this.db.application.findFirst({
      where: { id: parse(uuid, id), status: { not: 'DRAFT' }, ...inSchool(me) },
      include: {
        user: { select: { id: true, email: true, fullName: true, student: { select: { id: true, registrationNumber: true, status: true } } } },
        school: { select: { id: true, name: true, kind: true } }, combination: true,
        documents: { select: documentView, orderBy: { uploadedAt: 'asc' } }, events: { orderBy: { at: 'asc' } },
      },
    });
    if (!app) throw new NotFoundException('Application not found');
    return app;
  }

  private async eligibility(app: Awaited<ReturnType<ApplicationsController['find']>>) {
    const type = app.learnerType ?? 'PRIVATE_CANDIDATE';
    const required = await neededDocuments(this.settings, type, app.academic);
    const supplied = app.documents.filter((d) => d.status !== 'REJECTED').map((d) => d.type as string);
    if (supplied.includes('PASSPORT')) supplied.push('NATIONAL_ID');
    // The years between two national exams matter to private candidates only.
    const a = type === 'PRIVATE_CANDIDATE' ? candidateAcademic.parse(app.academic) : null;
    const result = checkEligibility({
      ...(a ? { exam: { examYear: a.examYear, oLevelYear: a.oLevelYear, ...(a.aLevelYear ? { aLevelYear: a.aLevelYear } : {}) } } : {}),
      combinationOpen: app.combination?.open ?? false, requiredDocuments: required, suppliedDocuments: supplied,
    }, { minYearsSinceOLevel: await this.settings.get('admission.min_years_o_level'), minYearsSinceALevel: await this.settings.get('admission.min_years_a_level') });
    // Two people cannot hold the same identity number, so this catches repeat applications. Without one, the name and birth date are compared.
    const p = app.personal as { idNumber?: string; fullName?: string; birthDate?: string };
    const same = p.idNumber ? [{ personal: { path: ['idNumber'], equals: p.idNumber } }] : [{ personal: { path: ['fullName'], equals: p.fullName ?? '' } }, { personal: { path: ['birthDate'], equals: p.birthDate ?? '' } }];
    const twin = await this.db.application.findFirst({ where: { id: { not: app.id }, status: { in: ['SUBMITTED', 'APPROVED', 'DOCUMENTS_REQUESTED'] }, AND: same }, select: { reference: true } });
    if (twin) result.problems.push(`The same ${p.idNumber ? 'ID number is' : 'name and birth date are'} on application ${twin.reference}`);
    if (app.combination?.notice) result.problems.push(app.combination.notice);
    return { eligible: result.problems.length === 0, problems: result.problems };
  }

  @Need('applications.review') @Get()
  list(@Me() me: CurrentUser, @Query('status') status?: string) {
    const wanted = parse(z.enum(['SUBMITTED', 'DOCUMENTS_REQUESTED', 'APPROVED', 'REJECTED']).optional(), status || undefined);
    return this.db.application.findMany({
      where: { status: wanted ?? { not: 'DRAFT' }, ...inSchool(me) }, orderBy: { submittedAt: 'asc' }, take: 200,
      select: {
        id: true, reference: true, status: true, submittedAt: true, programme: true, learnerType: true, user: { select: { fullName: true, email: true } },
        school: { select: { name: true } }, combination: { select: { code: true, name: true } }, _count: { select: { documents: true } },
      },
    });
  }

  @Need('applications.review') @Get(':id')
  async one(@Me() me: CurrentUser, @Param('id') id: string) {
    const app = await this.find(me, id);
    await audit(this.db, me, 'application.viewed', 'Application', app.id);
    return { ...app, eligibility: await this.eligibility(app) };
  }

  /** ?as=pdf gives a PDF copy of an image. The original file is always kept. */
  @Need('applications.review') @Get('documents/:id')
  async document(@Me() me: CurrentUser, @Param('id') id: string, @Query('as') as: string | undefined, @Res({ passthrough: true }) res: FastifyReply) {
    const doc = await this.db.document.findFirst({ where: { id: parse(uuid, id), application: { status: { not: 'DRAFT' }, ...inSchool(me) } } });
    if (!doc) throw new NotFoundException();
    await audit(this.db, me, 'document.opened', 'Document', doc.id);
    if (as === 'pdf' && doc.mime !== 'application/pdf') {
      res.header('content-disposition', disposition('attachment', `${doc.fileName.replace(/\.\w+$/, '')}.pdf`));
      return new StreamableFile(await imageToPdf(this.storage.path(doc.storageKey)), { type: 'application/pdf' });
    }
    res.header('content-disposition', disposition(as === 'pdf' ? 'attachment' : 'inline', doc.fileName));
    return new StreamableFile(this.storage.read(doc.storageKey), { type: doc.mime });
  }

  @Need('applications.review') @Post('documents/:id/review') @HttpCode(200)
  async reviewDocument(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const input = parse(z.object({ status: z.enum(['ACCEPTED', 'REJECTED']), note: text(300).optional() }), body);
    const doc = await this.db.document.findFirst({ where: { id: parse(uuid, id), application: { status: { in: ['SUBMITTED', 'DOCUMENTS_REQUESTED'] }, ...inSchool(me) } } });
    if (!doc) throw new NotFoundException();
    return this.db.$transaction(async (tx) => {
      await audit(tx, me, `document.${input.status.toLowerCase()}`, 'Document', doc.id, { note: input.note ?? null });
      return tx.document.update({ where: { id: doc.id }, data: { status: input.status, note: input.note ?? null }, select: documentView });
    });
  }

  @Need('applications.review') @Post(':id/decide') @HttpCode(200)
  async decide(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const input = parse(z.discriminatedUnion('decision', [
      z.object({ decision: z.literal('APPROVE'), overrideReason: text(500).optional() }),
      z.object({ decision: z.literal('REJECT'), note: text(1000) }),
      z.object({ decision: z.literal('REQUEST_DOCUMENTS'), note: text(1000) }),
    ]), body);
    const app = await this.find(me, id);
    if (app.status !== 'SUBMITTED') throw new ConflictException('This application is not waiting for a decision');
    const reference = app.reference ?? '';

    if (input.decision !== 'APPROVE') {
      const status = input.decision === 'REJECT' ? 'REJECTED' : 'DOCUMENTS_REQUESTED';
      await this.db.$transaction(async (tx) => {
        await this.move(tx, me, app.id, status, input.note);
        await this.notifier.send(tx, app.user.id, input.decision === 'REJECT' ? 'application.rejected' : 'application.documents', { reference, note: input.note }, `app-${status}:${app.id}:${Date.now()}`);
      });
      return { status };
    }

    if (app.documents.some((d) => d.status === 'PENDING')) throw new BadRequestException('Accept or reject every document first');
    const check = await this.eligibility(app);
    if (!check.eligible && !input.overrideReason) throw new BadRequestException({ message: 'Some checks did not pass. Give a reason to approve anyway.', problems: check.problems });
    return this.db.$transaction(async (tx) => {
      await this.move(tx, me, app.id, 'APPROVED', input.overrideReason ?? null);
      const student = await tx.student.create({ data: { userId: app.user.id, learnerType: app.learnerType ?? 'PRIVATE_CANDIDATE', schoolId: app.schoolId!, combinationId: app.combinationId!, subjectIds: app.subjectIds } });
      const term = await this.finance.currentTerm(tx);
      await this.finance.billTerm(tx, student.id, term.id, me.id);
      const initial = await this.finance.initialPayment(tx, student.id);
      await this.notifier.send(tx, app.user.id, 'application.approved', { reference, amount: francs(initial.amount), due: formatKigali(new Date(initial.dueOn), { dateStyle: 'long' }) }, `app-approved:${app.id}`);
      return { status: 'APPROVED', studentId: student.id, problems: check.problems };
    });
  }

  private async move(tx: Tx, me: CurrentUser, id: string, status: 'APPROVED' | 'REJECTED' | 'DOCUMENTS_REQUESTED', note: string | null) {
    const { count } = await tx.application.updateMany({ where: { id, status: 'SUBMITTED' }, data: { status, decisionNote: note, decidedById: me.id, decidedAt: new Date() } });
    if (count === 0) throw new ConflictException('Someone else already decided this application');
    await tx.applicationEvent.create({ data: { applicationId: id, actorId: me.id, kind: status, note } });
    await audit(tx, me, `application.${status.toLowerCase()}`, 'Application', id, { note });
  }
}
