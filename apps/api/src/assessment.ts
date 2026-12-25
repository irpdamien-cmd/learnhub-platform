import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Injectable, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { type AnswerKey, type AttemptResult, latestAndBest, markAnswer, retakeState, totalAttempt } from '@learnhub/rules/assessment';
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { Me, Need } from './auth.js';
import { audit, type CurrentUser, Db, formatKigali, inSchool, parse, text, type Tx, uuid, takes } from './common.js';
import { libraryFilter } from './content.js';
import { Prisma } from './generated/prisma/client.js';
import { Notifier } from './notifications.js';
import { Settings } from './settings.js';

const choice = z.object({ id: z.string().regex(/^[a-z0-9]{1,8}$/), text: text(500) });
const choices = z.array(choice).min(2).max(10).refine((c) => new Set(c.map((x) => x.id)).size === c.length, 'Choice ids must be different');
const base = { chapterId: uuid, prompt: text(5000), explanation: text(2000).optional() };

/** A question as the teacher writes it. `options` is shown to students, `key` never is. */
const questionInput = z.discriminatedUnion('type', [
  z.object({ ...base, type: z.literal('MULTIPLE_CHOICE'), options: z.object({ choices }), key: z.object({ correct: z.string() }) }),
  z.object({ ...base, type: z.literal('TRUE_FALSE'), options: z.object({}).default({}), key: z.object({ correct: z.boolean() }) }),
  z.object({ ...base, type: z.literal('MULTI_SELECT'), options: z.object({ choices }), key: z.object({ correct: z.array(z.string()).min(1), partialCredit: z.boolean() }) }),
  z.object({ ...base, type: z.literal('SHORT_ANSWER'), options: z.object({}).default({}), key: z.object({ accepted: z.array(text(200)).min(1).max(20) }) }),
  z.object({ ...base, type: z.literal('FILL_BLANKS'), options: z.object({ count: z.number().int().min(1).max(20) }), key: z.object({ blanks: z.array(z.array(text(200)).min(1)) }) }),
  z.object({ ...base, type: z.literal('MATCHING'), options: z.object({ left: choices, right: choices }), key: z.object({ pairs: z.record(z.string(), z.string()) }) }),
  z.object({ ...base, type: z.literal('NUMERICAL'), options: z.object({ unit: z.string().max(20).optional() }).default({}), key: z.object({ value: z.number(), tolerance: z.number().min(0) }) }),
  z.object({ ...base, type: z.literal('ESSAY'), options: z.object({}).default({}), key: z.object({}).default({}) }),
]).superRefine((q, ctx) => {
  const fail = (message: string) => ctx.addIssue({ code: 'custom', path: ['key'], message });
  if (q.type === 'MULTIPLE_CHOICE' && !q.options.choices.some((c) => c.id === q.key.correct)) fail('The correct answer must be one of the choices');
  if (q.type === 'MULTI_SELECT' && !q.key.correct.every((k) => q.options.choices.some((c) => c.id === k))) fail('Correct answers must be among the choices');
  if (q.type === 'FILL_BLANKS' && q.key.blanks.length !== q.options.count) fail('Give an answer for every blank');
  if (q.type === 'MATCHING' && !q.options.left.every((l) => q.options.right.some((r) => r.id === q.key.pairs[l.id]))) fail('Match every item on the left');
});

const assessmentInput = z.object({
  classId: uuid, subjectId: uuid, chapterId: uuid.nullable().default(null), termId: uuid,
  kind: z.enum(['QUIZ', 'CHAPTER_TEST', 'ASSIGNMENT', 'MIDTERM', 'END_OF_TERM', 'REVISION', 'MOCK_NATIONAL']),
  title: text(150), instructions: text(3000).nullable().default(null),
  durationMinutes: z.number().int().min(1).max(100_000), passMark: z.number().int().min(0).max(100).optional(),
  opensAt: z.iso.datetime({ offset: true }), closesAt: z.iso.datetime({ offset: true }),
  extraAttempts: z.number().int().min(0).max(10).optional(), shuffleQuestions: z.boolean().default(false), shuffleOptions: z.boolean().default(false),
  wrongPenalty: z.number().min(0).max(10).default(0), release: z.enum(['IMMEDIATE', 'AFTER_CLOSE', 'MANUAL']).default('IMMEDIATE'),
  showAnswers: z.boolean().default(false), cameraRequired: z.boolean().default(false),
  questions: z.array(z.object({ questionId: uuid, marks: z.number().gt(0).max(200) })).min(1).max(200),
}).refine((a) => Date.parse(a.opensAt) < Date.parse(a.closesAt), { path: ['closesAt'], message: 'The closing time must be after the opening time' })
  .refine((a) => new Set(a.questions.map((q) => q.questionId)).size === a.questions.length, { path: ['questions'], message: 'A question appears twice' });

interface Layout { questions: string[]; options: Record<string, string[]> }

function shuffled<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

type AttemptRow = { status: string; marks: number | null; maxMarks: number | null; percentage: number | null; passed: boolean | null };
const toResult = (a: AttemptRow): AttemptResult => ({
  status: a.status === 'GRADED' || a.status === 'VOIDED' ? 'GRADED' : 'PENDING_GRADING', marks: a.marks ?? 0, maxMarks: a.maxMarks ?? 0,
  percentage: a.percentage, passed: a.passed,
});

@Injectable()
export class Assessments {
  constructor(private readonly db: Db, private readonly notifier: Notifier, private readonly settings: Settings) {}

  resultVisible(a: { release: string; released: boolean; closesAt: Date }): boolean {
    return a.released || a.release === 'IMMEDIATE' || (a.release === 'AFTER_CLOSE' && a.closesAt < new Date());
  }

  /** Marks everything that has an answer key and closes the attempt. Runs once per attempt. */
  async finish(tx: Tx, attemptId: string): Promise<void> {
    const { count } = await tx.attempt.updateMany({ where: { id: attemptId, status: 'IN_PROGRESS' }, data: { status: 'PENDING_GRADING', submittedAt: new Date() } });
    if (count === 0) return;
    const attempt = await tx.attempt.findUniqueOrThrow({
      where: { id: attemptId }, include: { answers: true, student: true, assessment: { include: { questions: { include: { question: { include: { key: true } } } } } } },
    });
    const given = new Map(attempt.answers.map((a) => [a.questionId, a.value]));
    const rows = attempt.assessment.questions.map(({ question, marks: maxMarks }) => {
      const key = { type: question.type, ...(question.key?.key as object) } as AnswerKey;
      const { marks, correct } = markAnswer({ key, answer: given.get(question.id), maxMarks, penalty: attempt.assessment.wrongPenalty });
      return { questionId: question.id, marks, correct };
    });
    // One statement for the whole paper, because a full class sends its answers at the same moment.
    await tx.$executeRaw`
      INSERT INTO "Answer" ("attemptId", "questionId", marks, correct)
      SELECT ${attemptId}::uuid, r."questionId", r.marks, r.correct FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS r("questionId" uuid, marks float8, correct boolean)
      ON CONFLICT ("attemptId", "questionId") DO UPDATE SET marks = excluded.marks, correct = excluded.correct`;
    const limit = await this.settings.get('integrity.warning_limit');
    const signals = attempt.assessment.cameraRequired ? await tx.integrityEvent.count({ where: { attemptId, warned: true } }) : 0;
    await this.saveTotal(tx, attempt, new Map(rows.map((r) => [r.questionId, r.marks])), signals > limit);
  }

  /** Recalculates the attempt. It stays pending while an answer still needs a teacher. */
  async total(tx: Tx, attemptId: string, needsReview = false): Promise<void> {
    const attempt = await tx.attempt.findUniqueOrThrow({ where: { id: attemptId }, include: { answers: true, student: true, assessment: { include: { questions: true } } } });
    await this.saveTotal(tx, attempt, new Map(attempt.answers.map((a) => [a.questionId, a.marks])), needsReview);
  }

  private async saveTotal(tx: Tx, attempt: { id: string; student: { userId: string }; assessment: { title: string; passMark: number; release: string; released: boolean; closesAt: Date; questions: { questionId: string; marks: number }[] } }, marks: Map<string, number | null>, needsReview: boolean): Promise<void> {
    const total = totalAttempt(attempt.assessment.questions.map((q) => ({ marks: marks.get(q.questionId) ?? null, maxMarks: q.marks })), attempt.assessment.passMark);
    await tx.attempt.update({ where: { id: attempt.id }, data: { status: needsReview ? 'UNDER_REVIEW' : total.status, marks: total.marks, maxMarks: total.maxMarks, percentage: total.percentage, passed: total.passed } });
    if (!needsReview && total.status === 'GRADED' && this.resultVisible(attempt.assessment)) {
      await this.notifier.send(tx, attempt.student.userId, 'assessment.result', { title: attempt.assessment.title }, `result:${attempt.id}`);
    }
  }

  /** Submits attempts whose time ran out, using the answers saved so far. */
  async closeExpired(): Promise<number> {
    const late = await this.db.attempt.findMany({ where: { status: 'IN_PROGRESS', dueAt: { lt: new Date(Date.now() - 30_000) } }, select: { id: true }, take: 200 });
    for (const { id } of late) await this.db.$transaction((tx) => this.finish(tx, id));
    return late.length;
  }
}

@Controller('assessments')
export class AssessmentController {
  constructor(private readonly db: Db, private readonly engine: Assessments, private readonly settings: Settings, private readonly notifier: Notifier) {}

  private async teaches(me: CurrentUser, subjectId: string, classId?: string): Promise<void> {
    const row = await this.db.teacherAssignment.findFirst({ where: { teacherId: me.id, subjectId, ...(classId ? { classId } : {}) } });
    if (!row) throw new ForbiddenException('You are not assigned to this subject and class');
  }
  private async own(me: CurrentUser, id: string) {
    const a = await this.db.assessment.findFirst({ where: { id: parse(uuid, id), ...(me.role === 'TEACHER' ? { authorId: me.id } : inSchool(me)) } });
    if (!a) throw new NotFoundException('Assessment not found');
    return a;
  }

  // ── Questions ──

  @Need('assessments.create') @Get('questions')
  async questions(@Me() me: CurrentUser) {
    return this.db.question.findMany({ where: { authorId: me.id }, orderBy: { createdAt: 'desc' }, take: 500, include: { key: true, chapter: { include: { subject: { select: { id: true, name: true } } } } } });
  }

  private async store(tx: Tx, me: CurrentUser, q: z.output<typeof questionInput>) {
    return tx.question.create({
      data: { authorId: me.id, chapterId: q.chapterId, type: q.type, prompt: q.prompt, options: q.options as Prisma.InputJsonObject, key: { create: { key: q.key as Prisma.InputJsonObject, explanation: q.explanation ?? null } } },
    });
  }

  /** Accepts one question, or a list imported from the structured template. All are saved, or none. */
  @Need('assessments.create') @Post('questions')
  async addQuestions(@Me() me: CurrentUser, @Body() body: unknown) {
    const { questions } = parse(z.object({ questions: z.array(questionInput).min(1).max(200) }), body);
    const chapters = await this.db.chapter.findMany({ where: { id: { in: questions.map((q) => q.chapterId) } } });
    for (const q of questions) {
      const chapter = chapters.find((c) => c.id === q.chapterId);
      if (!chapter) throw new BadRequestException('Choose a chapter');
      await this.teaches(me, chapter.subjectId);
    }
    return this.db.$transaction(async (tx) => {
      const ids: string[] = [];
      for (const q of questions) ids.push((await this.store(tx, me, q)).id);
      return { ids };
    });
  }

  // ── Assessments ──

  @Need('assessments.create', 'marks.view') @Get()
  list(@Me() me: CurrentUser) {
    return this.db.assessment.findMany({
      where: me.role === 'TEACHER' ? { authorId: me.id } : inSchool(me), orderBy: { opensAt: 'desc' }, take: 200,
      include: { class: { select: { name: true } }, subject: { select: { name: true } }, _count: { select: { attempts: true, questions: true } } },
    });
  }

  @Need('assessments.create') @Post()
  async create(@Me() me: CurrentUser, @Body() body: unknown) {
    const { questions, ...input } = parse(assessmentInput, body);
    await this.teaches(me, input.subjectId, input.classId);
    const found = await this.db.question.findMany({ where: { id: { in: questions.map((q) => q.questionId) }, authorId: me.id, chapter: { subjectId: input.subjectId } } });
    if (found.length !== questions.length) throw new BadRequestException('Some questions are not yours or belong to another subject');
    return this.db.$transaction(async (tx) => {
      const a = await tx.assessment.create({
        data: {
          ...input, schoolId: me.schoolId!, authorId: me.id,
          passMark: input.passMark ?? (await this.settings.get('assessment.pass_mark')), extraAttempts: input.extraAttempts ?? (await this.settings.get('assessment.extra_attempts')),
          questions: { create: questions.map((q, position) => ({ ...q, position })) },
        },
      });
      await audit(tx, me, 'assessment.created', 'Assessment', a.id, { title: a.title });
      return a;
    });
  }

  @Need('assessments.create') @Post(':id/publish') @HttpCode(200)
  async publish(@Me() me: CurrentUser, @Param('id') id: string) {
    const a = await this.own(me, id);
    return this.db.$transaction(async (tx) => {
      const { count } = await tx.assessment.updateMany({ where: { id: a.id, published: false }, data: { published: true } });
      if (count === 0) throw new ConflictException('Already published');
      await audit(tx, me, 'assessment.published', 'Assessment', a.id);
      const [students, subject] = await Promise.all([
        tx.student.findMany({ where: { classId: a.classId, status: 'ACTIVE' }, select: { userId: true } }), tx.subject.findUniqueOrThrow({ where: { id: a.subjectId } }),
      ]);
      const when = (d: Date) => formatKigali(d, { dateStyle: 'medium', timeStyle: 'short' });
      await this.notifier.send(tx, students.map((s) => s.userId), 'assessment.published', { title: a.title, subject: subject.name, opens: when(a.opensAt), closes: when(a.closesAt) }, `assessment:${a.id}`);
      return { published: true };
    });
  }

  @Need('assessments.create') @Post(':id/release') @HttpCode(200)
  async release(@Me() me: CurrentUser, @Param('id') id: string) {
    const a = await this.own(me, id);
    await this.db.$transaction(async (tx) => {
      await tx.assessment.update({ where: { id: a.id }, data: { released: true } });
      await audit(tx, me, 'assessment.released', 'Assessment', a.id);
      const done = await tx.attempt.findMany({ where: { assessmentId: a.id, status: 'GRADED' }, include: { student: { select: { userId: true } } } });
      for (const t of done) await this.notifier.send(tx, t.student.userId, 'assessment.result', { title: a.title }, `result:${t.id}`);
    });
    return { released: true };
  }

  @Need('assessments.create', 'marks.view', 'integrity.review') @Get(':id/attempts')
  async attempts(@Me() me: CurrentUser, @Param('id') id: string) {
    const a = await this.own(me, id);
    const attempts = await this.db.attempt.findMany({
      where: { assessmentId: a.id }, orderBy: [{ student: { user: { fullName: 'asc' } } }, { number: 'asc' }],
      select: { id: true, number: true, status: true, submittedAt: true, marks: true, maxMarks: true, percentage: true, passed: true, student: { select: { id: true, registrationNumber: true, user: { select: { fullName: true } } } }, _count: { select: { integrity: true } } },
    });
    return { assessment: a, attempts };
  }

  private async attempt(me: CurrentUser, id: string) {
    const t = await this.db.attempt.findFirst({
      where: { id: parse(uuid, id), assessment: me.role === 'TEACHER' ? { authorId: me.id } : inSchool(me) },
      include: {
        student: { select: { registrationNumber: true, user: { select: { fullName: true } } } }, answers: true, integrity: { orderBy: { at: 'asc' } },
        assessment: { include: { questions: { orderBy: { position: 'asc' }, include: { question: { include: { key: true } } } } } },
      },
    });
    if (!t) throw new NotFoundException('Attempt not found');
    return t;
  }

  @Need('assessments.create', 'marks.view', 'integrity.review') @Get('attempts/:id')
  viewAttempt(@Me() me: CurrentUser, @Param('id') id: string) {
    return this.attempt(me, id);
  }

  @Need('assessments.create') @Put('attempts/:id/grades')
  async grade(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const input = parse(z.object({ feedback: text(3000).optional(), grades: z.array(z.object({ questionId: uuid, marks: z.number().min(0), comment: text(2000).optional() })).max(200) }), body);
    const t = await this.attempt(me, id);
    if (!['PENDING_GRADING', 'GRADED'].includes(t.status)) throw new ConflictException('This attempt cannot be graded now');
    return this.db.$transaction(async (tx) => {
      for (const g of input.grades) {
        const q = t.assessment.questions.find((x) => x.questionId === g.questionId);
        if (!q) throw new BadRequestException('This question is not in the assessment');
        // Objective marks come from the answer key. Only the Main Administrator can override them.
        if (q.question.type !== 'ESSAY') throw new ForbiddenException('This question is marked automatically');
        if (g.marks > q.marks) throw new BadRequestException(`The most marks for this question is ${q.marks}`);
        await tx.answer.update({ where: { attemptId_questionId: { attemptId: t.id, questionId: g.questionId } }, data: { marks: g.marks, comment: g.comment ?? null, gradedById: me.id } });
      }
      if (input.feedback) await tx.attempt.update({ where: { id: t.id }, data: { feedback: input.feedback } });
      await audit(tx, me, 'attempt.graded', 'Attempt', t.id, { before: t.marks, grades: input.grades.map((g) => ({ questionId: g.questionId, marks: g.marks })) });
      await this.engine.total(tx, t.id);
      return tx.attempt.findUniqueOrThrow({ where: { id: t.id }, select: { status: true, marks: true, maxMarks: true, percentage: true, passed: true } });
    });
  }

  @Need('results.override') @Post('attempts/:id/override') @HttpCode(200)
  async override(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const input = parse(z.object({ questionId: uuid, marks: z.number().min(0), reason: text(500) }), body);
    const t = await this.attempt(me, id);
    const q = t.assessment.questions.find((x) => x.questionId === input.questionId);
    if (!q || input.marks > q.marks || !['GRADED', 'PENDING_GRADING'].includes(t.status)) throw new BadRequestException('These marks are not valid for this question');
    return this.db.$transaction(async (tx) => {
      const before = t.answers.find((a) => a.questionId === input.questionId)?.marks ?? null;
      await tx.answer.update({ where: { attemptId_questionId: { attemptId: t.id, questionId: input.questionId } }, data: { marks: input.marks, gradedById: me.id } });
      await audit(tx, me, 'result.overridden', 'Attempt', t.id, { questionId: input.questionId, from: before, to: input.marks, reason: input.reason });
      await this.engine.total(tx, t.id);
      return { ok: true };
    });
  }

  // ── Integrity: signals are advice, people decide ──

  @Need('integrity.review') @Get('integrity/queue')
  queue(@Me() me: CurrentUser) {
    return this.db.attempt.findMany({
      where: { status: 'UNDER_REVIEW', assessment: inSchool(me) }, include: { integrity: { orderBy: { at: 'asc' } }, assessment: { select: { title: true } }, student: { select: { registrationNumber: true, user: { select: { fullName: true } } } } },
    });
  }

  @Need('integrity.review') @Post('integrity/:id/decide') @HttpCode(200)
  async decide(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const input = parse(z.object({ confirmed: z.array(uuid), note: text(1000), voidAttempt: z.boolean() }), body);
    const t = await this.attempt(me, id);
    if (t.status !== 'UNDER_REVIEW') throw new ConflictException('This attempt is not waiting for review');
    // Technical faults are never misconduct, whoever clicks the button.
    const misconduct = t.integrity.filter((e) => input.confirmed.includes(e.id) && ['LEFT_FRAME', 'POSSIBLE_ASSISTANCE', 'LEFT_PAGE'].includes(e.kind));
    const warningLimit = await this.settings.get('integrity.warning_limit');
    if (input.voidAttempt && misconduct.length <= warningLimit) throw new BadRequestException(`A zero needs more than ${warningLimit} confirmed violations. You confirmed ${misconduct.length}.`);
    return this.db.$transaction(async (tx) => {
      for (const e of t.integrity) await tx.integrityEvent.update({ where: { id: e.id }, data: { decision: misconduct.includes(e) ? 'CONFIRMED' : 'DISMISSED', reviewerId: me.id, reviewNote: input.note } });
      if (input.voidAttempt) await tx.attempt.update({ where: { id: t.id }, data: { status: 'VOIDED', marks: 0, percentage: 0, passed: false, feedback: input.note } });
      else {
        await tx.attempt.update({ where: { id: t.id }, data: { status: 'PENDING_GRADING' } });
        await this.engine.total(tx, t.id);
      }
      await audit(tx, me, input.voidAttempt ? 'attempt.voided' : 'attempt.cleared', 'Attempt', t.id, { confirmed: misconduct.length, note: input.note });
      return { status: input.voidAttempt ? 'VOIDED' : 'CLEARED' };
    });
  }
}

@Controller('my/assessments')
export class MyAssessmentController {
  constructor(private readonly db: Db, private readonly engine: Assessments) {}

  private async student(me: CurrentUser) {
    const s = me.studentId ? await this.db.student.findUnique({ where: { id: me.studentId } }) : null;
    if (s?.status !== 'ACTIVE') throw new ForbiddenException('Your learning account is not open yet');
    return s;
  }

  @Need('learn') @Get()
  async list(@Me() me: CurrentUser) {
    const s = await this.student(me);
    const rows = await this.db.assessment.findMany({
      where: { published: true, OR: [{ classId: s.classId ?? '00000000-0000-0000-0000-000000000000', ...takes(s) }, { attempts: { some: { studentId: s.id } } }] }, orderBy: { opensAt: 'desc' },
      include: { subject: { select: { id: true, name: true } }, attempts: { where: { studentId: s.id }, orderBy: { number: 'asc' } }, _count: { select: { questions: true } } },
    });
    return rows.map((a) => {
      const visible = this.engine.resultVisible(a);
      const finished = a.attempts.filter((t) => t.status !== 'IN_PROGRESS');
      const open = a.attempts.find((t) => t.status === 'IN_PROGRESS');
      const now = new Date();
      const retake = retakeState(finished.map(toResult), a.extraAttempts);
      return {
        id: a.id, title: a.title, kind: a.kind, subject: a.subject, opensAt: a.opensAt, closesAt: a.closesAt, durationMinutes: a.durationMinutes, passMark: a.passMark,
        questions: a._count.questions, cameraRequired: a.cameraRequired, openAttempt: open?.id ?? null,
        // Before release, "passed" must not leak through the retake state either.
        next: visible || finished.length === 0 ? retake : { state: 'AWAITING_RELEASE', attemptsLeft: 0 },
        canStart: !open && a.opensAt <= now && a.closesAt > now && (visible || finished.length === 0) && retake.state === 'MAY_ATTEMPT',
        ...(visible ? latestAndBest(finished.map(toResult)) : { latest: null, best: null }),
        attempts: finished.map((t) => ({ id: t.id, number: t.number, submittedAt: t.submittedAt, status: visible ? t.status : 'SUBMITTED', ...(visible ? { marks: t.marks, maxMarks: t.maxMarks, percentage: t.percentage, passed: t.passed } : {}) })),
      };
    });
  }

  @Need('learn') @Post(':id/start')
  async start(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const { cameraConsent } = parse(z.object({ cameraConsent: z.boolean().default(false) }), body);
    const s = await this.student(me);
    const a = await this.db.assessment.findFirst({ where: { id: parse(uuid, id), published: true, classId: s.classId ?? '', ...takes(s) }, include: { questions: { orderBy: { position: 'asc' }, include: { question: true } }, attempts: { where: { studentId: s.id }, orderBy: { number: 'asc' } } } }).catch(() => null);
    if (!a) throw new NotFoundException('Assessment not found');
    const open = a.attempts.find((t) => t.status === 'IN_PROGRESS');
    if (open) return { attemptId: open.id };
    const now = new Date();
    if (a.opensAt > now) throw new ConflictException('This assessment is not open yet');
    if (a.closesAt <= now) throw new ConflictException('This assessment is closed');
    if (a.cameraRequired && !cameraConsent) throw new BadRequestException({ message: 'This assessment uses your camera. Agree to continue, or ask your teacher for another arrangement.', code: 'CAMERA_CONSENT' });
    if (a.attempts.length && !this.engine.resultVisible(a)) throw new ConflictException('Wait for your result before trying again');
    const retake = retakeState(a.attempts.map(toResult), a.extraAttempts);
    if (retake.state !== 'MAY_ATTEMPT') throw new ConflictException({ PASSED: 'You have already passed', AWAITING_GRADING: 'Your last attempt is still being marked', REMEDIAL: 'You have used all your attempts. Speak to your teacher about repeating this part of the course.' }[retake.state]);

    const ids = a.questions.map((q) => q.questionId);
    const layout: Layout = { questions: a.shuffleQuestions ? shuffled(ids) : ids, options: {} };
    for (const { question } of a.questions) {
      const o = question.options as { choices?: { id: string }[]; right?: { id: string }[] };
      const list = (o.choices ?? o.right)?.map((c) => c.id);
      // The right-hand column is always mixed, because its written order is usually the answer.
      if (list) layout.options[question.id] = a.shuffleOptions || o.right ? shuffled(list) : list;
    }
    const attempt = await this.db.attempt.create({
      data: {
        assessmentId: a.id, studentId: s.id, number: a.attempts.length + 1, layout: layout as unknown as Prisma.InputJsonObject,
        dueAt: new Date(Math.min(now.getTime() + a.durationMinutes * 60_000, a.closesAt.getTime())), cameraConsentAt: a.cameraRequired ? now : null,
      },
    });
    return { attemptId: attempt.id };
  }

  private async mine(me: CurrentUser, id: string) {
    const t = me.studentId ? await this.db.attempt.findFirst({ where: { id: parse(uuid, id), studentId: me.studentId } }) : null;
    if (!t) throw new NotFoundException('Attempt not found');
    return t;
  }

  /** The exam paper. Built field by field so that no answer key can be included. */
  @Need('learn') @Get('attempts/:id')
  async paper(@Me() me: CurrentUser, @Param('id') id: string) {
    const t = await this.mine(me, id);
    const a = await this.db.assessment.findUniqueOrThrow({
      where: { id: t.assessmentId },
      select: { title: true, instructions: true, cameraRequired: true, passMark: true, questions: { select: { marks: true, question: { select: { id: true, type: true, prompt: true, options: true } } } } },
    });
    if (t.status !== 'IN_PROGRESS') throw new ConflictException('This attempt is finished');
    const layout = t.layout as unknown as Layout;
    const answers = await this.db.answer.findMany({ where: { attemptId: t.id }, select: { questionId: true, value: true } });
    const byId = new Map(a.questions.map((q) => [q.question.id, q]));
    return {
      id: t.id, number: t.number, title: a.title, instructions: a.instructions, cameraRequired: a.cameraRequired, dueAt: t.dueAt, now: new Date(),
      questions: layout.questions.flatMap((qid) => {
        const q = byId.get(qid);
        if (!q) return [];
        const options = q.question.options as Record<string, unknown>;
        const order = layout.options[qid];
        const sort = (list: unknown) => order?.map((oid) => (list as { id: string }[]).find((c) => c.id === oid));
        return [{ id: qid, type: q.question.type, prompt: q.question.prompt, marks: q.marks, options: { ...options, ...(options.choices ? { choices: sort(options.choices) } : {}), ...(options.right ? { right: sort(options.right) } : {}) } }];
      }),
      answers: Object.fromEntries(answers.map((x) => [x.questionId, x.value])),
    };
  }

  @Need('learn') @Put('attempts/:id/answers')
  async save(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const { answers } = parse(z.object({ answers: z.record(uuid, z.json()) }), body);
    const t = await this.mine(me, id);
    if (t.status !== 'IN_PROGRESS' || t.dueAt.getTime() + 15_000 < Date.now()) throw new ConflictException('Time is up. Your saved answers will be marked.');
    if (JSON.stringify(answers).length > 400_000) throw new BadRequestException('Your answers are too long');
    const allowed = new Set((t.layout as unknown as Layout).questions);
    const rows = Object.entries(answers).filter(([qid]) => allowed.has(qid));
    await this.db.$transaction(async (tx) => {
      // Locking the attempt keeps a late save from changing answers after marking.
      const [live] = await tx.$queryRaw<{ status: string }[]>`SELECT status::text FROM "Attempt" WHERE id = ${t.id}::uuid FOR UPDATE`;
      if (live?.status !== 'IN_PROGRESS') throw new ConflictException('This attempt is finished');
      for (const [questionId, value] of rows) {
        const data = { value: value === null ? Prisma.JsonNull : (value as Prisma.InputJsonValue), savedAt: new Date() };
        await tx.answer.upsert({ where: { attemptId_questionId: { attemptId: t.id, questionId } }, create: { attemptId: t.id, questionId, ...data }, update: data });
      }
    });
    return { saved: rows.length };
  }

  @Need('learn') @Post('attempts/:id/submit') @HttpCode(200)
  async submit(@Me() me: CurrentUser, @Param('id') id: string) {
    const t = await this.mine(me, id);
    await this.db.$transaction((tx) => this.engine.finish(tx, t.id), { timeout: 20_000 });
    return this.result(me, id);
  }

  @Need('learn') @Post('attempts/:id/integrity') @HttpCode(200)
  async signal(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const { kind } = parse(z.object({ kind: z.enum(['CAMERA_DISCONNECTED', 'POOR_LIGHTING', 'NETWORK_INTERRUPTED', 'LEFT_FRAME', 'POSSIBLE_ASSISTANCE', 'LEFT_PAGE']) }), body);
    const t = await this.mine(me, id);
    if (t.status !== 'IN_PROGRESS') return { warning: null, count: 0 };
    const technical = ['CAMERA_DISCONNECTED', 'POOR_LIGHTING', 'NETWORK_INTERRUPTED'].includes(kind);
    const total = await this.db.integrityEvent.count({ where: { attemptId: t.id } });
    if (total < 200) await this.db.integrityEvent.create({ data: { attemptId: t.id, kind, warned: !technical } });
    const count = await this.db.integrityEvent.count({ where: { attemptId: t.id, warned: true } });
    return {
      count,
      warning: technical
        ? 'We noticed a technical problem with your camera or connection. This is not counted against you.'
        : 'Attention: Please remain focused on your examination. The system has detected an activity that may require attention. Continued violations may affect your examination result.',
    };
  }

  @Need('learn') @Get('attempts/:id/result')
  async result(@Me() me: CurrentUser, @Param('id') id: string) {
    const t = await this.mine(me, id);
    const a = await this.db.assessment.findUniqueOrThrow({ where: { id: t.assessmentId }, include: { questions: { orderBy: { position: 'asc' }, include: { question: { include: { chapter: true, key: true } } } } } });
    if (t.status === 'IN_PROGRESS') throw new ConflictException('This attempt is still open');
    if (t.status === 'UNDER_REVIEW') return { id: t.id, title: a.title, status: 'UNDER_REVIEW', message: 'This attempt is being reviewed by the school. No decision has been made.' };
    if (!this.engine.resultVisible(a)) return { id: t.id, title: a.title, status: 'SUBMITTED', message: 'Your answers are in. Your result will appear when it is released.' };

    const answers = new Map((await this.db.answer.findMany({ where: { attemptId: t.id } })).map((x) => [x.questionId, x]));
    const all = await this.db.attempt.findMany({ where: { assessmentId: a.id, studentId: t.studentId, status: { not: 'IN_PROGRESS' } }, orderBy: { number: 'asc' } });
    const retake = retakeState(all.map(toResult), a.extraAttempts);
    // Correct answers are shown only when the teacher allows it and the student has no attempts left to use them in.
    const reveal = a.showAnswers && (retake.state !== 'MAY_ATTEMPT' || a.closesAt < new Date());

    const weak = new Map<string, { chapterId: string; title: string; got: number; max: number }>();
    for (const q of a.questions) {
      const c = q.question.chapter;
      const w = weak.get(c.id) ?? { chapterId: c.id, title: `Chapter ${c.number}: ${c.title}`, got: 0, max: 0 };
      w.got += Math.max(0, answers.get(q.questionId)?.marks ?? 0);
      w.max += q.marks;
      weak.set(c.id, w);
    }
    const topics = t.status === 'GRADED' ? [...weak.values()].filter((w) => (w.got / w.max) * 100 < a.passMark) : [];
    const materials = topics.length
      ? await this.db.material.findMany({ where: { AND: [await libraryFilter(this.db, t.studentId), { chapterId: { in: topics.map((w) => w.chapterId) } }] }, select: { id: true, title: true, kind: true, chapterId: true } })
      : [];
    return {
      id: t.id, assessmentId: a.id, title: a.title, status: t.status, number: t.number, marks: t.marks, maxMarks: t.maxMarks, percentage: t.percentage, passed: t.passed, passMark: a.passMark, feedback: t.feedback,
      ...latestAndBest(all.map(toResult)), next: a.closesAt < new Date() && retake.state === 'MAY_ATTEMPT' ? { state: 'CLOSED', attemptsLeft: 0 } : retake,
      weakTopics: topics.map((w) => ({ title: w.title, percentage: Math.round((w.got / w.max) * 100), materials: materials.filter((m) => m.chapterId === w.chapterId).map(({ id: mid, title, kind }) => ({ id: mid, title, kind })) })),
      questions: a.questions.map((q) => {
        const x = answers.get(q.questionId);
        return { id: q.questionId, type: q.question.type, prompt: q.question.prompt, options: q.question.options, answer: x?.value ?? null, marks: x?.marks ?? null, maxMarks: q.marks, correct: x?.correct ?? null, comment: x?.comment ?? null, ...(reveal ? { key: q.question.key?.key, explanation: q.question.key?.explanation } : {}) };
      }),
    };
  }
}
