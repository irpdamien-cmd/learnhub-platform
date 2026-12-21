import {
  BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Header, HttpCode, Injectable,
  NotFoundException, Param, Post, Put, Query, Req, Res, StreamableFile,
} from '@nestjs/common';
import { mayIssueRegistrationNumber, formatRegistrationNumber } from '@learnhub/rules/admission';
import { type Instalment, requiredBy, totals } from '@learnhub/rules/finance';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { Me, Need } from './auth.js';
import { addDays, audit, type CurrentUser, day, Db, formatKigali, inSchool, kigaliToday, nextNumber, parse, text, type Tx, uuid } from './common.js';
import type { LearnerType, SchoolKind } from './generated/prisma/enums.js';
import { learnerType } from './learners.js';
import { Notifier } from './notifications.js';
import { receiptPdf } from './pdf.js';
import { Settings } from './settings.js';
import { disposition, Storage } from './storage.js';

export const francs = (n: number): string => n.toLocaleString('en-US').replace(/,/g, ' ');
const CHANNELS = ['EKASH', 'MOMO', 'BANK', 'CASH'] as const;
export const CHANNEL_NAMES: Record<string, string> = { EKASH: 'eKash', MOMO: 'Mobile Money', BANK: 'Bank', CASH: 'Cash' };
const amount = z.number().int('Use whole francs').min(1).max(10_000_000);

const toRule = (e: { id: string; kind: 'CHARGE' | 'PAYMENT' | 'REVERSAL' | 'REFUND' | 'DISCOUNT'; amount: number; reversesId: string | null }) => ({
  id: e.id, kind: e.kind, amount: e.amount, ...(e.reversesId ? { reversesId: e.reversesId } : {}),
});

@Injectable()
export class Finance {
  constructor(
    private readonly db: Db,
    private readonly settings: Settings,
    private readonly notifier: Notifier,
  ) {}

  async currentTerm(tx: Tx) {
    const today = new Date(`${kigaliToday()}T00:00:00Z`);
    const term = await tx.term.findFirst({ where: { endsOn: { gte: today }, year: { current: true } }, orderBy: { startsOn: 'asc' }, include: { year: true } });
    if (!term) throw new ConflictException('No current or upcoming term is set up. Ask the Main Administrator to add the academic calendar.');
    return term;
  }

  /** What a learner pays. A price of the course is used in place of the same item for the kind of learner. */
  async prices(tx: Tx, yearId: string, who: { schoolKind: SchoolKind; learnerType: LearnerType; combinationId: string }) {
    const items = await tx.feeItem.findMany({ where: { yearId, schoolKind: who.schoolKind, active: true, OR: [
      { learnerType: null, combinationId: null }, { learnerType: who.learnerType, combinationId: null }, { combinationId: who.combinationId },
    ] } });
    const ofCourse = items.filter((i) => i.combinationId);
    // A professional course has no usual price, because each one needs other materials, exams and certificates.
    const complete = who.schoolKind === 'PARTNER' || who.learnerType !== 'PROFESSIONAL' ? items.some((i) => i.frequency === 'PER_TERM') : ofCourse.length > 0;
    return complete ? [...ofCourse, ...items.filter((i) => !i.combinationId && !ofCourse.some((c) => c.code === i.code))] : [];
  }

  /** Charges one term to a student. Charging the same term twice changes nothing. */
  async billTerm(tx: Tx, studentId: string, termId: string, actorId: string | null): Promise<boolean> {
    const student = await tx.student.findUniqueOrThrow({ where: { id: studentId }, include: { school: true, combination: true } });
    const term = await tx.term.findUniqueOrThrow({ where: { id: termId } });
    const items = await this.prices(tx, term.yearId, { schoolKind: student.school.kind, learnerType: student.learnerType, combinationId: student.combinationId });
    if (!items.length) throw new ConflictException(`The price of ${student.combination.name} is not set yet. The Main Administrator sets it under Prices.`);
    const alreadyCharged = new Set((await tx.ledgerEntry.findMany({
      where: { studentId, kind: 'CHARGE', reversedBy: null }, select: { reference: true },
    })).map((e) => e.reference));

    const today = kigaliToday();
    const start = day(term.startsOn);
    const end = day(term.endsOn);
    const length = (Date.parse(end) - Date.parse(start)) / 86_400_000;
    let earliest = today;
    const plan: Instalment[] = (await this.settings.get('payment.plan')).map((step) => {
      const due = step.daysAfterBilling !== null ? addDays(today, step.daysAfterBilling) : addDays(start, Math.round((length * (step.termPercent ?? 100)) / 100));
      // Joining late must not create a deadline in the past or before an earlier instalment.
      if (due > earliest) earliest = due;
      return { label: step.label, cumulativePercent: step.cumulativePercent, dueOn: earliest };
    });

    const charges = items.map((item) => ({ item, reference: item.frequency === 'ONCE' ? `FEE:${item.code}` : `FEE:${item.code}:${termId}` })).filter((c) => !alreadyCharged.has(c.reference));
    // A course paid once has nothing to pay in its later terms.
    if (!charges.length) return false;
    const created = await tx.termBilling.createManyAndReturn({ data: [{ studentId, termId, plan: plan as object[] }], skipDuplicates: true });
    if (!created[0]) return false;
    for (const { item, reference } of charges) {
      await tx.ledgerEntry.create({
        data: { studentId, billingId: created[0].id, kind: 'CHARGE', amount: item.amount, reference, createdById: actorId,
          description: item.frequency === 'ONCE' ? item.label : `${item.label}, term ${term.number}` },
      });
    }
    return true;
  }

  /**
   * Payments settle the oldest term first. Each term's instalments apply to its own fees,
   * on top of everything owed for earlier terms. Personal sessions have their own account.
   * Money paid for a cancelled session counts towards the usual fees, so it is never lost.
   */
  async summary(tx: Tx, studentId: string) {
    const [all, billings] = await Promise.all([
      tx.ledgerEntry.findMany({ where: { studentId }, orderBy: { number: 'asc' }, include: { session: { select: { status: true } } } }),
      tx.termBilling.findMany({ where: { studentId }, include: { term: { include: { year: true } } }, orderBy: { term: { startsOn: 'asc' } } }),
    ]);
    const entries = all.filter((e) => !e.session || e.session.status === 'CANCELLED');
    const sessions = totals(all.filter((e) => !entries.includes(e)).map(toRule));
    const { totalFees, paid } = totals(entries.map(toRule));
    const today = kigaliToday();
    const schedule: { term: string; label: string; dueOn: string; cumulative: number; status: 'PAID' | 'DUE' | 'OVERDUE' }[] = [];
    let before = 0;
    for (const b of billings) {
      const mine = entries.filter((e) => e.billingId === b.id || (e.kind === 'REVERSAL' && entries.some((t) => t.id === e.reversesId && t.billingId === b.id)));
      const charged = totals(mine.map(toRule)).totalFees;
      for (const step of b.plan as unknown as Instalment[]) {
        const cumulative = before + requiredBy(charged, step.cumulativePercent);
        schedule.push({
          term: `Term ${b.term.number}, ${b.term.year.name}`, label: step.label, dueOn: step.dueOn, cumulative,
          status: paid >= cumulative ? 'PAID' : step.dueOn < today ? 'OVERDUE' : 'DUE',
        });
      }
      before += charged;
    }
    const unpaid = schedule.filter((s) => s.status !== 'PAID');
    const overdue = unpaid.filter((s) => s.status === 'OVERDUE').at(-1);
    return {
      totalFees, paid, balance: totalFees - paid, cleared: totalFees > 0 && paid >= totalFees, schedule,
      next: unpaid[0] ? { label: unpaid[0].label, dueOn: unpaid[0].dueOn, amount: unpaid[0].cumulative - paid } : null,
      overdueAmount: overdue ? overdue.cumulative - paid : 0,
      sessionsDue: Math.max(0, sessions.totalFees - sessions.paid),
    };
  }

  /** What is still to be paid for one personal session. */
  async sessionDue(tx: Tx, sessionId: string): Promise<number> {
    const { totalFees, paid } = totals((await tx.ledgerEntry.findMany({ where: { sessionId } })).map(toRule));
    return Math.max(0, totalFees - paid);
  }

  /** What must be verified before a registration number is issued: the registration fee, or the first instalment if higher. */
  async initialPayment(tx: Tx, studentId: string): Promise<{ amount: number; dueOn: string }> {
    const billing = await tx.termBilling.findFirst({ where: { studentId }, include: { entries: true }, orderBy: { createdAt: 'asc' } });
    const first = (billing?.plan as unknown as Instalment[] | undefined)?.[0];
    if (!billing || !first) return { amount: 0, dueOn: '' };
    const charged = totals(billing.entries.map(toRule)).totalFees;
    const registration = billing.entries.find((e) => e.reference === 'FEE:REGISTRATION')?.amount ?? 0;
    return { amount: Math.max(registration, requiredBy(charged, first.cumulativePercent)), dueOn: first.dueOn };
  }

  /** Opens the learning account once both conditions are met. */
  async registerIfReady(tx: Tx, studentId: string, actor: CurrentUser | null): Promise<string | null> {
    await tx.$queryRaw`SELECT id FROM "Student" WHERE id = ${studentId}::uuid FOR UPDATE`;
    const student = await tx.student.findUniqueOrThrow({ where: { id: studentId }, include: { user: { include: { application: true } } } });
    if (student.registrationNumber) return student.registrationNumber;
    const { paid } = await this.summary(tx, studentId);
    const initial = await this.initialPayment(tx, studentId);
    const approved = student.user.application?.status === 'APPROVED';
    if (!mayIssueRegistrationNumber({ approved, verifiedPaid: paid, requiredInitialPayment: initial.amount })) return null;
    const year = Number(kigaliToday().slice(0, 4));
    const number = formatRegistrationNumber(await this.settings.get('admission.registration_pattern'), year, await nextNumber(tx, `registration:${year}`));
    await tx.student.update({ where: { id: studentId }, data: { registrationNumber: number, status: 'ACTIVE', registeredAt: new Date() } });
    await audit(tx, actor, 'student.registered', 'Student', studentId, { number });
    await this.notifier.send(tx, student.userId, 'student.registered', { number }, `registered:${studentId}`);
    return number;
  }
}

const paymentInput = z.object({
  amount,
  channel: z.enum(CHANNELS),
  reference: z.string().trim().min(4, 'Enter the transaction reference').max(60).regex(/^[\w ./-]+$/, 'Use letters and numbers only').transform((r) => r.toUpperCase()),
  paidAt: z.iso.date('Enter the date you paid').refine((d) => d <= kigaliToday(), 'The date cannot be in the future'),
});

@Controller('finance')
export class FinanceController {
  constructor(
    private readonly db: Db,
    private readonly finance: Finance,
    private readonly settings: Settings,
    private readonly notifier: Notifier,
    private readonly storage: Storage,
  ) {}

  private async student(me: CurrentUser, id: string) {
    const student = await this.db.student.findFirst({
      where: { id: parse(uuid, id), ...inSchool(me) },
      include: { user: { select: { fullName: true, email: true, phone: true } }, school: { select: { name: true, kind: true } }, combination: { select: { code: true } } },
    });
    if (!student) throw new NotFoundException('Student not found');
    return student;
  }

  private async account(studentId: string) {
    const [summary, entries, claims, initial] = await Promise.all([
      this.finance.summary(this.db, studentId),
      this.db.ledgerEntry.findMany({ where: { studentId }, orderBy: { number: 'desc' }, include: { receipt: { select: { id: true, number: true } }, reversedBy: { select: { id: true } } } }),
      this.db.paymentClaim.findMany({ where: { studentId }, orderBy: { createdAt: 'desc' }, select: { id: true, amount: true, channel: true, reference: true, paidAt: true, status: true, reviewNote: true, createdAt: true, session: { select: { startsAt: true, subject: { select: { name: true } } } } } }),
      this.finance.initialPayment(this.db, studentId),
    ]);
    return { summary, initial, claims, entries: entries.map(({ createdById: _, ...e }) => ({ ...e, reversed: e.reversedBy !== null })) };
  }

  // ── Student ──

  @Need('learn') @Get('mine')
  async mine(@Me() me: CurrentUser) {
    if (!me.studentId) throw new NotFoundException('Your fees appear here once your application is approved');
    const student = await this.student(me, me.studentId);
    const application = student.registrationNumber ? null : await this.db.application.findUnique({ where: { userId: me.id }, select: { reference: true } });
    return {
      student: { registrationNumber: student.registrationNumber, status: student.status },
      // The student ID exists only after the first payment, so that one carries the application number.
      payTo: { ...(await this.settings.get('payment.ekash')), reference: student.registrationNumber ?? application?.reference ?? '', firstPayment: !student.registrationNumber },
      ...(await this.account(me.studentId)),
    };
  }

  @Need('learn') @Post('claims')
  async claim(@Me() me: CurrentUser, @Req() req: FastifyRequest) {
    if (!me.studentId) throw new ForbiddenException('Your application must be approved before you pay');
    const fields: Record<string, unknown> = {};
    let evidence: { key: string; mime: string } | null = null;
    for await (const part of req.parts({ limits: { files: 1 } })) {
      if (part.type === 'file') {
        const saved = await this.storage.save('evidence', part, ['application/pdf', 'image/png', 'image/jpeg'], 10 * 1048576);
        evidence = { key: saved.key, mime: saved.mime };
      } else fields[part.fieldname] = part.value;
    }
    const input = parse(paymentInput.extend({ amount: z.coerce.number().pipe(amount), sessionId: uuid.optional() }), fields);
    if (input.sessionId) {
      const session = await this.db.personalSession.findFirst({ where: { id: input.sessionId, studentId: me.studentId, status: { in: ['ADMITTED', 'HELD'] } } });
      if (!session) throw new NotFoundException('This session is not waiting for a payment');
      const due = await this.finance.sessionDue(this.db, session.id);
      if (!due) throw new ConflictException('This session is already paid');
      if (input.amount !== due) throw new BadRequestException({ message: 'Please check the highlighted fields', fields: [{ path: 'amount', message: `This session costs ${francs(due)} RWF. Send this amount apart from your fees.` }] });
      if (await this.db.paymentClaim.findFirst({ where: { sessionId: session.id, status: 'PENDING' } })) throw new ConflictException('A payment for this session is already waiting to be confirmed');
    }
    const claim = await this.db.paymentClaim.create({
      data: { ...input, paidAt: new Date(input.paidAt), studentId: me.studentId, submittedById: me.id, evidenceKey: evidence?.key ?? null, evidenceMime: evidence?.mime ?? null },
    });
    return { id: claim.id, status: claim.status };
  }

  // ── Accountant ──

  @Need('finance.view') @Get('claims')
  claims(@Me() me: CurrentUser, @Query('status') status?: string) {
    return this.db.paymentClaim.findMany({
      where: { status: parse(z.enum(['PENDING', 'VERIFIED', 'REJECTED']).default('PENDING'), status ?? undefined), student: inSchool(me) },
      orderBy: { createdAt: 'asc' }, take: 200,
      include: { session: { select: { startsAt: true, subject: { select: { name: true } } } }, student: { select: { id: true, registrationNumber: true, user: { select: { fullName: true } }, school: { select: { name: true } } } } },
    });
  }

  @Need('finance.view') @Get('claims/:id/evidence')
  async evidence(@Me() me: CurrentUser, @Param('id') id: string, @Res({ passthrough: true }) res: FastifyReply) {
    const claim = await this.db.paymentClaim.findFirst({ where: { id: parse(uuid, id), student: inSchool(me) } });
    if (!claim?.evidenceKey) throw new NotFoundException('No file was attached');
    res.header('content-disposition', disposition('inline', `payment-${claim.reference}`));
    return new StreamableFile(this.storage.read(claim.evidenceKey), { type: claim.evidenceMime ?? 'application/octet-stream' });
  }

  /** Money received at the office. A different person must verify it. */
  @Need('finance.record') @Post('students/:id/payments')
  async record(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const student = await this.student(me, id);
    const input = parse(paymentInput, body);
    return this.db.$transaction(async (tx) => {
      const claim = await tx.paymentClaim.create({ data: { ...input, paidAt: new Date(input.paidAt), studentId: student.id, submittedById: me.id } });
      await audit(tx, me, 'payment.recorded', 'PaymentClaim', claim.id, { amount: input.amount, reference: input.reference });
      return { id: claim.id, status: claim.status };
    });
  }

  @Need('finance.verify') @Post('claims/:id/verify') @HttpCode(200)
  async verify(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const input = parse(z.object({ checkedAgainstRecords: z.literal(true, 'Confirm that you found this payment in the official records'), rraNumber: text(60).optional() }), body);
    const claim = await this.db.paymentClaim.findFirst({ where: { id: parse(uuid, id), student: inSchool(me) }, include: { student: { include: { user: { select: { fullName: true } } } }, session: { include: { subject: true } } } });
    if (!claim) throw new NotFoundException('Payment not found');
    if (claim.submittedById === me.id) throw new ForbiddenException('You recorded this payment, so another person must verify it');
    return this.db.$transaction(async (tx) => {
      const { count } = await tx.paymentClaim.updateMany({ where: { id: claim.id, status: 'PENDING' }, data: { status: 'VERIFIED', reviewedById: me.id, reviewedAt: new Date() } });
      if (count === 0) throw new ConflictException('This payment was already reviewed');
      const entry = await tx.ledgerEntry.create({
        data: { studentId: claim.studentId, kind: 'PAYMENT', amount: claim.amount, channel: claim.channel, reference: claim.reference, claimId: claim.id, sessionId: claim.sessionId, createdById: me.id, description: `Payment by ${CHANNEL_NAMES[claim.channel] ?? claim.channel}${claim.session ? `, personal session of ${claim.session.subject.name}` : ''}` },
      });
      const year = kigaliToday().slice(0, 4);
      const receipt = await tx.receipt.create({ data: { entryId: entry.id, rraNumber: input.rraNumber ?? null, number: `RCT-${year}-${String(await nextNumber(tx, `receipt:${year}`)).padStart(5, '0')}` } });
      await audit(tx, me, 'payment.verified', 'PaymentClaim', claim.id, { amount: claim.amount, reference: claim.reference, receipt: receipt.number });
      const { balance } = await this.finance.summary(tx, claim.studentId);
      if (claim.session?.status === 'ADMITTED' && !(await this.finance.sessionDue(tx, claim.session.id))) {
        await this.notifier.send(tx, claim.session.teacherId, 'session.paid', { student: claim.student.user.fullName, subject: claim.session.subject.name, when: formatKigali(claim.session.startsAt, { dateStyle: 'full', timeStyle: 'short' }) }, `session-paid:${claim.id}`);
      }
      await this.notifier.send(tx, claim.student.userId, 'payment.verified', { amount: francs(claim.amount), receipt: receipt.number, balance: francs(balance) }, `payment:${claim.id}`);
      const registrationNumber = await this.finance.registerIfReady(tx, claim.studentId, me);
      return { receipt: receipt.number, balance, registrationNumber };
    });
  }

  @Need('finance.verify') @Post('claims/:id/reject') @HttpCode(200)
  async reject(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const { note } = parse(z.object({ note: text(500) }), body);
    const claim = await this.db.paymentClaim.findFirst({ where: { id: parse(uuid, id), student: inSchool(me) }, include: { student: true } });
    if (!claim) throw new NotFoundException('Payment not found');
    return this.db.$transaction(async (tx) => {
      const { count } = await tx.paymentClaim.updateMany({ where: { id: claim.id, status: 'PENDING' }, data: { status: 'REJECTED', reviewedById: me.id, reviewedAt: new Date(), reviewNote: note } });
      if (count === 0) throw new ConflictException('This payment was already reviewed');
      await audit(tx, me, 'payment.rejected', 'PaymentClaim', claim.id, { note });
      await this.notifier.send(tx, claim.student.userId, 'payment.rejected', { reference: claim.reference, note }, `payment-rejected:${claim.id}`);
      return { status: 'REJECTED' };
    });
  }

  @Need('finance.view') @Get('students')
  async students(@Me() me: CurrentUser, @Query('q') q = '') {
    const rows = await this.db.student.findMany({
      where: {
        ...inSchool(me),
        ...(q ? { OR: [{ registrationNumber: { contains: q, mode: 'insensitive' } }, { user: { fullName: { contains: q, mode: 'insensitive' } } }] } : {}),
      },
      orderBy: { createdAt: 'desc' }, take: 100,
      include: { user: { select: { fullName: true } }, school: { select: { name: true } }, combination: { select: { code: true } } },
    });
    return Promise.all(rows.map(async (s) => {
      const { totalFees, paid, balance, overdueAmount, next } = await this.finance.summary(this.db, s.id);
      return { id: s.id, name: s.user.fullName, school: s.school.name, combination: s.combination.code, registrationNumber: s.registrationNumber, status: s.status, totalFees, paid, balance, overdueAmount, next };
    }));
  }

  @Need('finance.view') @Get('students/:id')
  async studentAccount(@Me() me: CurrentUser, @Param('id') id: string) {
    const s = await this.student(me, id);
    return { student: { id: s.id, name: s.user.fullName, school: s.school.name, registrationNumber: s.registrationNumber, status: s.status }, ...(await this.account(s.id)) };
  }

  @Need('finance.view', 'learn') @Get('receipts/:id') @Header('content-type', 'application/pdf')
  async receipt(@Me() me: CurrentUser, @Param('id') id: string, @Res({ passthrough: true }) res: FastifyReply) {
    const own = me.permissions.has('finance.view') ? inSchool(me) : { id: me.studentId ?? '00000000-0000-0000-0000-000000000000' };
    const receipt = await this.db.receipt.findFirst({
      where: { id: parse(uuid, id), entry: { student: own } },
      include: { entry: { include: { reversedBy: true, student: { include: { user: true, school: true, combination: true } } } } },
    });
    if (!receipt) throw new NotFoundException('Receipt not found');
    res.header('content-disposition', disposition('attachment', `${receipt.number}.pdf`));
    const { student } = receipt.entry;
    return new StreamableFile(await receiptPdf({
      institution: await this.settings.all(), number: receipt.number, rraNumber: receipt.rraNumber, issued: formatKigali(receipt.issuedAt, { dateStyle: 'long', timeStyle: 'short' }),
      student: student.user.fullName, registrationNumber: student.registrationNumber ?? 'Not issued yet', school: student.school.name, combination: student.combination.name,
      amount: receipt.entry.amount, channel: CHANNEL_NAMES[receipt.entry.channel ?? ''] ?? receipt.entry.channel ?? '', reference: receipt.entry.reference ?? '', reversed: receipt.entry.reversedBy !== null,
      balance: (await this.finance.summary(this.db, student.id)).balance,
    }));
  }

  @Need('finance.totals') @Get('overview')
  async overview(@Me() me: CurrentUser) {
    const school = me.schoolId;
    // A reversed entry and its reversal cancel out. Reversals are dated by the original entry.
    const live = await this.db.$queryRaw<{ studentId: string; personal: boolean; code: string; term: string | null; kind: string; amount: number; date: string }[]>`
      SELECT e."studentId", p.id IS NOT NULL AND p.status <> 'CANCELLED' AS personal, c.code, e.kind::text, e.amount, to_char(e."createdAt" AT TIME ZONE 'Africa/Kigali', 'YYYY-MM-DD') AS date,
             CASE WHEN t.id IS NULL THEN NULL ELSE y.name || ' term ' || t.number END AS term
      FROM "LedgerEntry" e JOIN "Student" s ON s.id = e."studentId" JOIN "Combination" c ON c.id = s."combinationId"
      LEFT JOIN "PersonalSession" p ON p.id = e."sessionId" LEFT JOIN "TermBilling" b ON b.id = e."billingId" LEFT JOIN "Term" t ON t.id = b."termId" LEFT JOIN "AcademicYear" y ON y.id = t."yearId"
      WHERE e.kind <> 'REVERSAL' AND NOT EXISTS (SELECT 1 FROM "LedgerEntry" r WHERE r."reversesId" = e.id)
        AND (${school}::uuid IS NULL OR s."schoolId" = ${school}::uuid)`;
    const sign = { CHARGE: [1, 0], DISCOUNT: [-1, 0], PAYMENT: [0, 1], REFUND: [0, -1] } as Record<string, [number, number]>;
    const students = new Map<string, { fees: number; paid: number }>();
    const byCombination: Record<string, number> = {};
    const byDay: Record<string, number> = {};
    const byMonth: Record<string, number> = {};
    const expectedByTerm: Record<string, number> = {};
    let expected = 0;
    let collected = 0;
    const sessions = { charged: 0, paid: 0 };
    for (const e of live) {
      const [fee, pay] = sign[e.kind]!;
      if (e.personal) {
        sessions.charged += fee * e.amount;
        sessions.paid += pay * e.amount;
        continue;
      }
      const s = students.get(e.studentId) ?? { fees: 0, paid: 0 };
      s.fees += fee * e.amount;
      s.paid += pay * e.amount;
      students.set(e.studentId, s);
      expected += fee * e.amount;
      collected += pay * e.amount;
      if (pay) {
        byCombination[e.code] = (byCombination[e.code] ?? 0) + pay * e.amount;
        byDay[e.date] = (byDay[e.date] ?? 0) + pay * e.amount;
        byMonth[e.date.slice(0, 7)] = (byMonth[e.date.slice(0, 7)] ?? 0) + pay * e.amount;
      } else if (e.term) expectedByTerm[e.term] = (expectedByTerm[e.term] ?? 0) + fee * e.amount;
    }
    const list = [...students.values()];
    const billings = await this.db.termBilling.findMany({ where: { student: inSchool(me) }, select: { studentId: true, plan: true } });
    const late = billings.filter((b) => (b.plan as unknown as Instalment[]).some((p) => p.dueOn < kigaliToday()));
    const overdue = (await Promise.all([...new Set(late.map((b) => b.studentId))].map((id) => this.finance.summary(this.db, id)))).filter((s) => s.overdueAmount > 0).length;
    return {
      expected, collected, outstanding: list.reduce((sum, s) => sum + Math.max(0, s.fees - s.paid), 0),
      fullyPaid: list.filter((s) => s.fees > 0 && s.paid >= s.fees).length, partlyPaid: list.filter((s) => s.paid > 0 && s.paid < s.fees).length,
      unpaid: list.filter((s) => s.paid <= 0 && s.fees > 0).length, overdue,
      pendingClaims: await this.db.paymentClaim.count({ where: { status: 'PENDING', student: inSchool(me) } }),
      sessions, byCombination, byMonth, expectedByTerm,
      byDay: Object.fromEntries(Array.from({ length: 30 }, (_, i) => addDays(kigaliToday(), i - 29)).map((d) => [d, byDay[d] ?? 0])),
    };
  }

  @Need('finance.view') @Get('export.csv') @Header('content-type', 'text/csv; charset=utf-8')
  async export(@Me() me: CurrentUser, @Query() query: unknown, @Res({ passthrough: true }) res: FastifyReply) {
    const { from, to } = parse(z.object({ from: z.iso.date(), to: z.iso.date() }), query);
    const entries = await this.db.ledgerEntry.findMany({
      where: { createdAt: { gte: new Date(`${from}T00:00:00+02:00`), lt: new Date(`${addDays(to, 1)}T00:00:00+02:00`) }, student: inSchool(me) },
      orderBy: { number: 'asc' }, include: { receipt: true, student: { include: { user: true, school: true, combination: true } } },
    });
    await audit(this.db, me, 'finance.exported', 'LedgerEntry', null, { from, to, rows: entries.length });
    res.header('content-disposition', disposition('attachment', `learnhub-ledger-${from}-to-${to}.csv`));
    const head = ['No', 'Date', 'School', 'Registration number', 'Student', 'Combination', 'Type', 'Description', 'Channel', 'Reference', 'Receipt', 'Amount (RWF)'];
    const rows = entries.map((e) => [e.number, formatKigali(e.createdAt, { dateStyle: 'short', timeStyle: 'short' }), e.student.school.name, e.student.registrationNumber, e.student.user.fullName, e.student.combination.code, e.kind, e.description, e.channel, e.reference, e.receipt?.number, e.amount]);
    return `\uFEFF${[head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
  }

  // ── Corrections: the accountant asks, the Main Administrator decides ──

  @Need('finance.request_adjustment') @Post('adjustments')
  async requestAdjustment(@Me() me: CurrentUser, @Body() body: unknown) {
    const input = parse(z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('REVERSAL'), targetEntryId: uuid, reason: text(500) }),
      z.object({ kind: z.enum(['REFUND', 'DISCOUNT']), studentId: uuid, amount, reason: text(500) }),
    ]), body);
    let studentId: string;
    let value: number;
    if (input.kind === 'REVERSAL') {
      const target = await this.db.ledgerEntry.findFirst({ where: { id: input.targetEntryId, student: inSchool(me) }, include: { reversedBy: true } });
      if (!target || target.kind === 'REVERSAL') throw new NotFoundException('Entry not found');
      if (target.reversedBy) throw new ConflictException('This entry is already reversed');
      [studentId, value] = [target.studentId, target.amount];
    } else {
      [studentId, value] = [(await this.student(me, input.studentId)).id, input.amount];
    }
    return this.db.$transaction(async (tx) => {
      const request = await tx.adjustmentRequest.create({ data: { kind: input.kind, studentId, amount: value, reason: input.reason, requestedById: me.id, targetEntryId: input.kind === 'REVERSAL' ? input.targetEntryId : null } });
      await audit(tx, me, 'adjustment.requested', 'AdjustmentRequest', request.id, { kind: input.kind, amount: value, reason: input.reason });
      return request;
    });
  }

  @Need('finance.adjust', 'finance.request_adjustment') @Get('adjustments')
  async adjustments(@Me() me: CurrentUser) {
    const rows = await this.db.adjustmentRequest.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
    const students = new Map((await this.db.student.findMany({ where: { id: { in: rows.map((r) => r.studentId) }, ...inSchool(me) }, include: { user: { select: { fullName: true } } } })).map((s) => [s.id, s]));
    return rows.filter((r) => students.has(r.studentId)).map((r) => ({ ...r, student: students.get(r.studentId)!.user.fullName, registrationNumber: students.get(r.studentId)!.registrationNumber }));
  }

  @Need('finance.adjust') @Post('adjustments/:id/decide') @HttpCode(200)
  async decideAdjustment(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const { approve } = parse(z.object({ approve: z.boolean() }), body);
    const request = await this.db.adjustmentRequest.findUnique({ where: { id: parse(uuid, id) } });
    if (!request) throw new NotFoundException();
    return this.db.$transaction(async (tx) => {
      const { count } = await tx.adjustmentRequest.updateMany({ where: { id: request.id, status: 'PENDING' }, data: { status: approve ? 'APPROVED' : 'REJECTED', decidedById: me.id, decidedAt: new Date() } });
      if (count === 0) throw new ConflictException('This request was already decided');
      if (approve) {
        await tx.$queryRaw`SELECT id FROM "Student" WHERE id = ${request.studentId}::uuid FOR UPDATE`;
        const { paid, balance } = await this.finance.summary(tx, request.studentId);
        if (request.kind === 'REFUND' && request.amount > paid) throw new BadRequestException('The refund is more than the student has paid');
        if (request.kind === 'DISCOUNT' && request.amount > balance) throw new BadRequestException('The discount is more than the student owes');
        const billing = request.kind === 'DISCOUNT' ? await tx.termBilling.findFirst({ where: { studentId: request.studentId }, orderBy: { createdAt: 'desc' } }) : null;
        // A correction stays in the account of the entry it corrects.
        const target = request.targetEntryId ? await tx.ledgerEntry.findUnique({ where: { id: request.targetEntryId } }) : null;
        await tx.ledgerEntry.create({ data: { studentId: request.studentId, billingId: billing?.id ?? null, kind: request.kind, amount: request.amount, reversesId: request.targetEntryId, sessionId: target?.sessionId ?? null, description: `${request.kind === 'REVERSAL' ? 'Reversal' : request.kind === 'REFUND' ? 'Refund' : 'Discount'}: ${request.reason}`, createdById: me.id } });
      }
      await audit(tx, me, approve ? 'adjustment.approved' : 'adjustment.rejected', 'AdjustmentRequest', request.id, { kind: request.kind, amount: request.amount });
      return { status: approve ? 'APPROVED' : 'REJECTED' };
    });
  }

  // ── Fees and billing ──

  @Need('finance.view', 'fees.manage') @Get('fees')
  fees() {
    return this.db.feeItem.findMany({ where: { active: true, year: { current: true } }, orderBy: [{ schoolKind: 'asc' }, { learnerType: 'asc' }, { frequency: 'asc' }, { createdAt: 'asc' }], include: { combination: { select: { id: true, code: true, name: true, kind: true } } } });
  }

  /** Sets a price. The old row is kept, and amounts already charged do not change. */
  @Need('fees.manage') @Put('fees')
  async setFee(@Me() me: CurrentUser, @Body() body: unknown) {
    const input = parse(z.object({ yearId: uuid, schoolKind: z.enum(['OWN', 'PARTNER']), learnerType: learnerType.nullable().default(null), combinationId: uuid.nullable().default(null), code: z.string().regex(/^[A-Z_]{2,30}$/), label: text(80), amount, frequency: z.enum(['ONCE', 'PER_TERM']) }), body);
    if (input.schoolKind === 'PARTNER' ? input.learnerType || input.combinationId : !input.learnerType === !input.combinationId) throw new BadRequestException('Give the kind of student or the course this price is for');
    return this.db.$transaction(async (tx) => {
      const old = await tx.feeItem.findFirst({ where: { yearId: input.yearId, schoolKind: input.schoolKind, learnerType: input.learnerType, combinationId: input.combinationId, code: input.code, active: true } });
      if (old) await tx.feeItem.update({ where: { id: old.id }, data: { active: false } });
      const item = await tx.feeItem.create({ data: input });
      await audit(tx, me, 'fees.changed', 'FeeItem', item.id, { code: input.code, schoolKind: input.schoolKind, learnerType: input.learnerType, combinationId: input.combinationId, from: old?.amount ?? null, to: input.amount });
      return item;
    });
  }

  /** Takes away the price of a course. The usual price of the kind of student can only be changed. */
  @Need('fees.manage') @Delete('fees/:id') @HttpCode(204)
  async removeFee(@Me() me: CurrentUser, @Param('id') id: string) {
    await this.db.$transaction(async (tx) => {
      const { count } = await tx.feeItem.updateMany({ where: { id: parse(uuid, id), active: true, combinationId: { not: null } }, data: { active: false } });
      if (!count) throw new NotFoundException('Price not found');
      await audit(tx, me, 'fees.removed', 'FeeItem', id);
    });
  }

  @Need('fees.manage') @Post('terms/:id/bill') @HttpCode(200)
  async billAll(@Me() me: CurrentUser, @Param('id') id: string) {
    const term = await this.db.term.findUnique({ where: { id: parse(uuid, id) } });
    if (!term) throw new NotFoundException('Term not found');
    const students = await this.db.student.findMany({ where: { status: 'ACTIVE', billings: { none: { termId: term.id } } }, select: { id: true } });
    let billed = 0;
    const problems = new Set<string>();
    for (const s of students) {
      try {
        if (await this.db.$transaction((tx) => this.finance.billTerm(tx, s.id, term.id, me.id))) billed++;
      } catch (error) {
        // A course without a price must not stop the others.
        if (!(error instanceof ConflictException)) throw error;
        problems.add(error.message);
      }
    }
    await audit(this.db, me, 'term.billed', 'Term', term.id, { billed, problems: [...problems] });
    return { billed, problems: [...problems] };
  }
}

/** Quotes a cell, and stops spreadsheet programs running text that starts like a formula. */
function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replaceAll('"', '""')}"`;
}
