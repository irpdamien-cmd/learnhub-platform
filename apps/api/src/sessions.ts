import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Injectable, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { totals } from '@learnhub/rules/finance';
import { isAvailable, type Slot } from '@learnhub/rules/timetable';
import { z } from 'zod';
import { Me, Need } from './auth.js';
import { addDays, audit, type CurrentUser, Db, formatKigali, inSchool, kigaliTime, kigaliToday, newToken, parse, text, type Tx, uuid } from './common.js';
import { francs } from './finance.js';
import type { Prisma } from './generated/prisma/client.js';
import { Notifier } from './notifications.js';
import { Settings } from './settings.js';

/** A booking in one of these states keeps the time of the teacher and the student. */
export const TAKEN = ['REQUESTED', 'ADMITTED', 'HELD'] as const;
const DAYS_AHEAD = 21;
const MAX_BLOCKS = 2;
const MAX_OPEN = 5;
const when = (d: Date) => formatKigali(d, { dateStyle: 'full', timeStyle: 'short' });
/** 1 is Monday, 7 is Sunday. */
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay() || 7;

/** Lessons and personal sessions are in two tables, so one lock per teacher keeps them from taking the same hour. */
export async function lockTeacher(tx: Tx, teacherId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${teacherId}, 0))`;
}

const view = {
  id: true, topic: true, startsAt: true, endsAt: true, price: true, status: true, note: true, openedAt: true, studentJoinedAt: true, createdAt: true, studentId: true, teacherId: true,
  subject: { select: { id: true, name: true } }, teacher: { select: { fullName: true } },
  student: { select: { registrationNumber: true, userId: true, schoolId: true, user: { select: { fullName: true, phone: true } }, school: { select: { name: true } }, combination: { select: { code: true, name: true } } } },
  entries: { select: { id: true, kind: true, amount: true, reversesId: true } }, claims: { where: { status: 'PENDING' as const }, select: { id: true } },
} as const;
type Row = Prisma.PersonalSessionGetPayload<{ select: typeof view }>;

const money = (s: Pick<Row, 'entries'>) => totals(s.entries.map((e) => ({ id: e.id, kind: e.kind, amount: e.amount, ...(e.reversesId ? { reversesId: e.reversesId } : {}) })));
const isPaid = (s: Pick<Row, 'entries'>) => { const { totalFees, paid } = money(s); return paid >= totalFees; };

@Injectable()
export class PersonalSessions {
  constructor(private readonly db: Db, private readonly notifier: Notifier) {}

  /** The people in charge at the school of the student, and those who work for every school. */
  private async inCharge(tx: Tx, schoolId: string): Promise<string[]> {
    const people = await tx.user.findMany({
      where: { status: 'ACTIVE', OR: [{ role: 'MAIN_ADMIN' }, { role: { in: ['HEAD_OF_SCHOOL', 'STUDENT_AFFAIRS'] }, schoolId }, { role: 'ACCOUNTANT', OR: [{ schoolId: null }, { schoolId }] }] }, select: { id: true },
    });
    return people.map((p) => p.id);
  }

  async tell(tx: Tx, s: Row, state: string, note = ''): Promise<void> {
    const vars = { student: s.student.user.fullName, teacher: s.teacher.fullName, subject: s.subject.name, when: when(s.startsAt), price: francs(s.price), topic: s.topic, state, note };
    await this.notifier.send(tx, await this.inCharge(tx, s.student.schoolId), 'session.staff', vars, `session-staff:${s.id}:${state}`);
  }

  /** Frees the time and takes the charge back. Money already paid moves to the usual fees of the student. */
  async cancel(tx: Tx, s: Row, actor: CurrentUser | null, note: string): Promise<void> {
    const { count } = await tx.personalSession.updateMany({ where: { id: s.id, status: s.status }, data: { status: 'CANCELLED', note, decidedById: actor?.id ?? null, decidedAt: new Date() } });
    if (!count) throw new ConflictException('This session has just changed. Reload the page.');
    const reversed = new Set(s.entries.map((e) => e.reversesId));
    for (const e of s.entries.filter((x) => x.kind === 'CHARGE' && !reversed.has(x.id))) {
      await tx.ledgerEntry.create({ data: { studentId: s.studentId, sessionId: s.id, kind: 'REVERSAL', amount: e.amount, reversesId: e.id, description: 'Personal session cancelled', createdById: actor?.id ?? null } });
    }
    await audit(tx, actor, 'session.cancelled', 'PersonalSession', s.id, { note });
    const { paid } = money(s);
    const back = paid > 0 ? `\nThe ${francs(paid)} RWF you paid now counts towards your usual fees. Ask the accounts office if you prefer to receive it back.` : '';
    const vars = { subject: s.subject.name, when: when(s.startsAt), student: s.student.user.fullName, note };
    await this.notifier.send(tx, s.student.userId, 'session.cancelled', { ...vars, note: `${note}${back}` }, `session-cancelled:${s.id}:student`);
    await this.notifier.send(tx, s.teacherId, 'session.cancelled', vars, `session-cancelled:${s.id}:teacher`);
    await this.tell(tx, s, 'cancelled', note);
  }

  /** Closes what nobody closed: requests without an answer, and sessions whose time is over. */
  async tidy(now = new Date()): Promise<void> {
    const over = new Date(now.getTime() - 30 * 60_000);
    await this.db.personalSession.updateMany({ where: { status: 'ADMITTED', openedAt: { not: null }, endsAt: { lt: over } }, data: { status: 'HELD' } });
    const lost = await this.db.personalSession.findMany({ where: { OR: [{ status: 'REQUESTED', startsAt: { lt: now } }, { status: 'ADMITTED', openedAt: null, endsAt: { lt: over } }] }, select: view });
    for (const s of lost) await this.db.$transaction((tx) => this.cancel(tx, s, null, s.status === 'REQUESTED' ? 'The teacher did not answer in time.' : 'The session did not take place.'));
  }

  async remind(minutes: number, now = new Date()): Promise<void> {
    const soon = await this.db.personalSession.findMany({ where: { status: 'ADMITTED', startsAt: { gt: now, lte: new Date(now.getTime() + minutes * 60_000) } }, select: view });
    for (const s of soon) {
      const vars = { subject: `personal ${s.subject.name}`, minutes: String(Math.round((s.startsAt.getTime() - now.getTime()) / 60_000)), date: formatKigali(s.startsAt, { dateStyle: 'full' }), time: formatKigali(s.startsAt, { timeStyle: 'short' }) };
      for (const userId of [s.teacherId, s.student.userId]) {
        const key = `session-soon:${s.id}:${userId}`;
        if (await this.db.notification.findUnique({ where: { dedupeKey: key }, select: { id: true } })) continue;
        await this.db.$transaction((tx) => this.notifier.send(tx, userId, 'lesson.reminder', vars, key));
      }
    }
  }
}

@Controller('sessions')
export class PersonalSessionsController {
  constructor(private readonly db: Db, private readonly settings: Settings, private readonly notifier: Notifier, private readonly sessions: PersonalSessions) {}

  private visible(me: CurrentUser): Prisma.PersonalSessionWhereInput {
    if (me.role === 'STUDENT') return { studentId: me.studentId ?? '00000000-0000-0000-0000-000000000000' };
    if (me.role === 'TEACHER') return { teacherId: me.id };
    if (!me.permissions.has('sessions.view')) throw new ForbiddenException('Your account is not allowed to do this');
    return { student: inSchool(me) };
  }

  private async find(me: CurrentUser, id: string): Promise<Row> {
    const row = await this.db.personalSession.findFirst({ where: { AND: [{ id: parse(uuid, id) }, this.visible(me)] }, select: view });
    if (!row) throw new NotFoundException('Session not found');
    return row;
  }

  private show(me: CurrentUser, { entries, claims, student, teacher, ...s }: Row) {
    const { totalFees, paid } = money({ entries });
    const staff = me.role !== 'STUDENT' && me.role !== 'TEACHER';
    return {
      ...s, teacher: teacher.fullName, student: { name: student.user.fullName, registrationNumber: student.registrationNumber, course: student.combination.name, school: student.school.name, ...(staff ? { phone: student.user.phone } : {}) },
      paid: paid >= totalFees, due: Math.max(0, totalFees - paid), waitingClaim: claims.length > 0,
    };
  }

  @Get()
  async list(@Me() me: CurrentUser) {
    const rows = await this.db.personalSession.findMany({ where: this.visible(me), orderBy: { startsAt: 'desc' }, take: 300, select: view });
    return { payFirst: await this.settings.get('sessions.pay_first'), sessions: rows.map((r) => this.show(me, r)) };
  }

  // ── Booking ──

  private async learner(me: CurrentUser) {
    const s = me.studentId ? await this.db.student.findUnique({ where: { id: me.studentId }, include: { combination: { include: { subjects: { include: { subject: true } } } } } }) : null;
    if (s?.status !== 'ACTIVE') throw new ForbiddenException('Your learning account is not open yet');
    return s;
  }

  /** Teachers of the student's own school who teach the subjects of the course this year. */
  private teachers(schoolId: string, subjectIds: string[]) {
    return this.db.user.findMany({
      where: { role: 'TEACHER', status: 'ACTIVE', schoolId, assignments: { some: { subjectId: { in: subjectIds }, class: { year: { current: true } } } } }, orderBy: { fullName: 'asc' },
      select: { id: true, fullName: true, assignments: { where: { subjectId: { in: subjectIds }, class: { year: { current: true } } }, select: { subjectId: true } }, availability: { select: { day: true, startMin: true, endMin: true } } },
    });
  }

  @Need('learn') @Get('options')
  async options(@Me() me: CurrentUser) {
    const s = await this.learner(me);
    const subjects = s.combination.subjects.filter((x) => !s.subjectIds.length || s.subjectIds.includes(x.subjectId)).map((x) => x.subject).sort((a, b) => a.name.localeCompare(b.name));
    const teachers = await this.teachers(s.schoolId, subjects.map((x) => x.id));
    return {
      price: (await this.settings.get('sessions.prices'))[s.learnerType], hours: await this.settings.get('sessions.block_hours'), maxBlocks: MAX_BLOCKS, payFirst: await this.settings.get('sessions.pay_first'), noticeHours: await this.settings.get('sessions.notice_hours'),
      subjects: subjects.map((x) => ({ id: x.id, name: x.name, teachers: teachers.filter((t) => t.assignments.some((a) => a.subjectId === x.id)).map((t) => ({ id: t.id, name: t.fullName })) })).filter((x) => x.teachers.length),
    };
  }

  /** The hours in the coming three weeks when the teacher and the student are both free. */
  private async free(s: Awaited<ReturnType<PersonalSessionsController['learner']>>, teacherId: string, blocks: number): Promise<{ date: string; starts: number[] }[]> {
    const length = blocks * (await this.settings.get('sessions.block_hours')) * 60;
    const earliest = Date.now() + (await this.settings.get('sessions.notice_hours')) * 3_600_000;
    const today = kigaliToday();
    const window = { startsAt: { lt: kigaliTime(addDays(today, DAYS_AHEAD + 1), 0) }, endsAt: { gt: new Date() } };
    const [availability, lessons, booked, closed] = await Promise.all([
      this.db.teacherAvailability.findMany({ where: { teacherId } }),
      this.db.lesson.findMany({ where: { ...window, status: { not: 'CANCELLED' }, OR: [{ teacherId }, ...(s.classId ? [{ classId: s.classId }] : [])] }, select: { startsAt: true, endsAt: true } }),
      this.db.personalSession.findMany({ where: { ...window, status: { in: [...TAKEN] }, OR: [{ teacherId }, { studentId: s.id }] }, select: { startsAt: true, endsAt: true } }),
      this.db.calendarEvent.findMany({ where: { ...window, kind: 'HOLIDAY', OR: [{ schoolId: null }, { schoolId: s.schoolId }] }, select: { startsAt: true, endsAt: true } }),
    ]);
    const periods: Slot[] = availability.map((p) => ({ day: p.day, start: p.startMin, end: p.endMin }));
    const busy = [...lessons, ...booked, ...closed];
    return Array.from({ length: DAYS_AHEAD + 1 }, (_, i) => addDays(today, i)).map((date) => ({
      date,
      starts: Array.from({ length: 48 }, (_, i) => i * 30).filter((start) => {
        if (start + length > 1440 || !isAvailable({ day: weekday(date), start, end: start + length }, periods)) return false;
        const [from, to] = [kigaliTime(date, start), kigaliTime(date, start + length)];
        return from.getTime() >= earliest && !busy.some((b) => b.startsAt < to && b.endsAt > from);
      }),
    })).filter((d) => d.starts.length);
  }

  @Need('learn') @Get('times')
  async times(@Me() me: CurrentUser, @Query() query: unknown) {
    const q = parse(z.object({ teacherId: uuid, blocks: z.coerce.number().int().min(1).max(MAX_BLOCKS).default(1) }), query);
    const s = await this.learner(me);
    if (!(await this.teachers(s.schoolId, s.combination.subjects.map((x) => x.subjectId))).some((t) => t.id === q.teacherId)) throw new NotFoundException('Choose a teacher from the list');
    return this.free(s, q.teacherId, q.blocks);
  }

  @Need('learn') @Post()
  async book(@Me() me: CurrentUser, @Body() body: unknown) {
    const input = parse(z.object({ subjectId: uuid, teacherId: uuid, date: z.iso.date(), start: z.number().int().min(0).max(1439), blocks: z.number().int().min(1).max(MAX_BLOCKS), topic: text(500) }), body);
    const s = await this.learner(me);
    if (!s.combination.subjects.some((x) => x.subjectId === input.subjectId) || (s.subjectIds.length && !s.subjectIds.includes(input.subjectId))) throw new BadRequestException('Choose a subject of your course');
    if (!(await this.teachers(s.schoolId, [input.subjectId])).some((t) => t.id === input.teacherId)) throw new BadRequestException('Choose a teacher of this subject');
    const price = (await this.settings.get('sessions.prices'))[s.learnerType] * input.blocks;
    const hours = await this.settings.get('sessions.block_hours');
    const id = await this.db.$transaction(async (tx) => {
      await lockTeacher(tx, input.teacherId);
      if ((await tx.personalSession.count({ where: { studentId: s.id, status: 'REQUESTED' } })) >= MAX_OPEN) throw new ConflictException(`You already have ${MAX_OPEN} requests without an answer. Wait for your teachers first.`);
      if (!(await this.free(s, input.teacherId, input.blocks)).some((d) => d.date === input.date && d.starts.includes(input.start))) throw new ConflictException('This time is no longer free. Choose another one.');
      const row = await tx.personalSession.create({
        data: { studentId: s.id, subjectId: input.subjectId, teacherId: input.teacherId, topic: input.topic, price, startsAt: kigaliTime(input.date, input.start), endsAt: kigaliTime(input.date, input.start + input.blocks * hours * 60) }, select: view,
      });
      await audit(tx, me, 'session.requested', 'PersonalSession', row.id, { price, startsAt: row.startsAt.toISOString() });
      await this.notifier.send(tx, row.teacherId, 'session.requested', { student: row.student.user.fullName, subject: row.subject.name, when: when(row.startsAt), topic: row.topic }, `session-requested:${row.id}`);
      await this.sessions.tell(tx, row, 'booked, waiting for the teacher');
      return row.id;
    });
    return this.show(me, await this.find(me, id));
  }

  // ── The teacher decides ──

  private async mine(me: CurrentUser, id: string): Promise<Row> {
    const s = await this.find(me, id);
    if (s.teacherId !== me.id) throw new ForbiddenException('Only the teacher of this session can do this');
    return s;
  }

  /** Admitting the student confirms the time and charges the session, apart from the usual fees. */
  @Post(':id/admit') @HttpCode(200)
  async admit(@Me() me: CurrentUser, @Param('id') id: string) {
    const s = await this.mine(me, id);
    if (s.startsAt < new Date()) throw new ConflictException('The time of this session has passed');
    await this.db.$transaction(async (tx) => {
      const { count } = await tx.personalSession.updateMany({ where: { id: s.id, status: 'REQUESTED' }, data: { status: 'ADMITTED', decidedById: me.id, decidedAt: new Date() } });
      if (!count) throw new ConflictException('This request already has an answer');
      await tx.ledgerEntry.create({ data: { studentId: s.studentId, sessionId: s.id, kind: 'CHARGE', amount: s.price, reference: `SESSION:${s.id}`, createdById: me.id, description: `Personal session, ${s.subject.name}, ${formatKigali(s.startsAt, { dateStyle: 'medium' })}` } });
      await audit(tx, me, 'session.admitted', 'PersonalSession', s.id, { price: s.price });
      await this.notifier.send(tx, s.student.userId, 'session.admitted', { teacher: s.teacher.fullName, subject: s.subject.name, when: when(s.startsAt), price: francs(s.price) }, `session-admitted:${s.id}`);
      await this.sessions.tell(tx, s, 'admitted by the teacher');
    });
    return this.show(me, await this.find(me, id));
  }

  @Post(':id/decline') @HttpCode(200)
  async decline(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const { note } = parse(z.object({ note: text(300) }), body);
    const s = await this.mine(me, id);
    await this.db.$transaction(async (tx) => {
      const { count } = await tx.personalSession.updateMany({ where: { id: s.id, status: 'REQUESTED' }, data: { status: 'DECLINED', note, decidedById: me.id, decidedAt: new Date() } });
      if (!count) throw new ConflictException('This request already has an answer');
      await audit(tx, me, 'session.declined', 'PersonalSession', s.id, { note });
      await this.notifier.send(tx, s.student.userId, 'session.declined', { teacher: s.teacher.fullName, subject: s.subject.name, when: when(s.startsAt), note }, `session-declined:${s.id}`);
      await this.sessions.tell(tx, s, 'declined by the teacher', note);
    });
    return this.show(me, await this.find(me, id));
  }

  @Post(':id/cancel') @HttpCode(200)
  async cancel(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const { note } = parse(z.object({ note: text(300) }), body);
    const s = await this.find(me, id);
    if (me.role !== 'STUDENT' && me.role !== 'TEACHER' && !me.permissions.has('sessions.manage')) throw new ForbiddenException('Your account is not allowed to do this');
    if (s.status !== 'REQUESTED' && s.status !== 'ADMITTED') throw new ConflictException('This session can no longer be cancelled');
    if (s.openedAt || s.startsAt < new Date()) throw new ConflictException('This session has started, so it can no longer be cancelled');
    await this.db.$transaction((tx) => this.sessions.cancel(tx, s, me, note));
    return this.show(me, await this.find(me, id));
  }

  // ── The room ──

  @Post(':id/join') @HttpCode(200)
  async join(@Me() me: CurrentUser, @Param('id') id: string) {
    if (me.role !== 'TEACHER' && me.role !== 'STUDENT') throw new ForbiddenException('Only the teacher and the student enter a personal session');
    const s = await this.find(me, id);
    if (s.status !== 'ADMITTED') throw new ConflictException(s.status === 'REQUESTED' ? 'The teacher has not admitted this session yet' : 'This session is closed');
    if (Date.now() < s.startsAt.getTime() - 15 * 60_000) throw new ConflictException('The session opens 15 minutes before it starts');
    if (Date.now() > s.endsAt.getTime() + 30 * 60_000) throw new ConflictException('This session has ended');
    if ((await this.settings.get('sessions.pay_first')) && !isPaid(s)) throw new ConflictException('The session opens once the accountant has confirmed its payment');
    const server = await this.settings.get('meetings.server');
    if (!server) throw new ConflictException('Online classes are not connected yet. The Main Administrator can add the video server in settings.');
    if (me.role === 'STUDENT' && !s.openedAt) throw new ConflictException('The teacher has not opened the session yet. Please try again in a moment.');
    // Two presses at the same moment must lead to one room.
    if (!s.openedAt) await this.db.personalSession.updateMany({ where: { id: s.id, openedAt: null }, data: { openedAt: new Date(), roomName: `learnhub-${newToken()}` } });
    if (me.role === 'STUDENT' && !s.studentJoinedAt) await this.db.personalSession.update({ where: { id: s.id }, data: { studentJoinedAt: new Date() } });
    const { roomName } = await this.db.personalSession.findUniqueOrThrow({ where: { id: s.id }, select: { roomName: true } });
    return { url: `${server.replace(/\/$/, '')}/${roomName}`, title: `${s.subject.name}, ${s.student.user.fullName}`, visitId: null };
  }

  @Post(':id/end') @HttpCode(200)
  async end(@Me() me: CurrentUser, @Param('id') id: string) {
    const s = await this.mine(me, id);
    const { count } = await this.db.personalSession.updateMany({ where: { id: s.id, status: 'ADMITTED', openedAt: { not: null } }, data: { status: 'HELD' } });
    if (!count) throw new ConflictException('This session is not open');
    await audit(this.db, me, 'session.held', 'PersonalSession', s.id);
    return { ended: true };
  }
}
