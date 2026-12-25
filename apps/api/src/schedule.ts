import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { isAvailable } from '@learnhub/rules/timetable';
import { z } from 'zod';
import { Me, Need } from './auth.js';
import { addDays, audit, type CurrentUser, day, Db, formatKigali, inSchool, kigaliTime, kigaliToday, newToken, parse, text, type Tx, uuid, takes } from './common.js';
import type { Prisma } from './generated/prisma/client.js';
import { Notifier } from './notifications.js';
import { lockTeacher, TAKEN } from './sessions.js';
import { Settings } from './settings.js';

const minute = z.number().int().min(0).max(1440);
const dateLabel = (d: Date) => formatKigali(d, { dateStyle: 'full' });
const timeLabel = (d: Date) => formatKigali(d, { timeStyle: 'short' });
/** 1 is Monday, 7 is Sunday. */
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay() || 7;

const lessonView = {
  id: true, startsAt: true, endsAt: true, online: true, status: true, cancelNote: true, teacherId: true,
  class: { select: { id: true, name: true, schoolId: true } }, subject: { select: { id: true, name: true } }, room: { select: { name: true } },
  meeting: { select: { startedAt: true, endedAt: true } },
} as const;

@Controller('schedule')
export class ScheduleController {
  constructor(private readonly db: Db, private readonly notifier: Notifier, private readonly settings: Settings) {}

  /** Lessons this person may see. */
  private async visible(me: CurrentUser): Promise<Prisma.LessonWhereInput> {
    if (me.role === 'TEACHER') return { teacherId: me.id };
    if (me.role === 'STUDENT') {
      const student = me.studentId ? await this.db.student.findUnique({ where: { id: me.studentId } }) : null;
      if (student?.status !== 'ACTIVE' || !student.classId) return { id: { in: [] } };
      return { classId: student.classId, ...takes(student) };
    }
    if (!me.permissions.has('timetable.manage') && !me.permissions.has('attendance.view')) return { id: { in: [] } };
    return { class: inSchool(me) };
  }

  private async lesson(me: CurrentUser, id: string) {
    const lesson = await this.db.lesson.findFirst({ where: { AND: [{ id: parse(uuid, id) }, await this.visible(me)] }, include: { class: true, subject: true, meeting: true } });
    if (!lesson) throw new NotFoundException('Lesson not found');
    return lesson;
  }

  @Get()
  async range(@Me() me: CurrentUser, @Query() query: unknown) {
    const q = parse(z.object({ from: z.iso.date().default(kigaliToday()), to: z.iso.date().optional(), classId: uuid.optional(), teacherId: uuid.optional() }), query);
    const to = q.to ?? addDays(q.from, 6);
    if (to < q.from || Date.parse(to) - Date.parse(q.from) > 100 * 86_400_000) throw new BadRequestException('Choose a period of up to 100 days');
    const window = { gte: kigaliTime(q.from, 0), lt: kigaliTime(addDays(to, 1), 0) };
    const [lessons, events, people] = await Promise.all([
      this.db.lesson.findMany({ where: { AND: [await this.visible(me), { startsAt: window, ...(q.classId ? { classId: q.classId } : {}), ...(q.teacherId ? { teacherId: q.teacherId } : {}) }] }, orderBy: { startsAt: 'asc' }, take: 2000, select: lessonView }),
      this.events(me, window),
      this.db.user.findMany({ where: { role: 'TEACHER' }, select: { id: true, fullName: true } }),
    ]);
    const names = new Map(people.map((p) => [p.id, p.fullName]));
    // A person's own admitted sessions stand beside their classes.
    const own = me.role === 'TEACHER' ? { teacherId: me.id } : me.studentId ? { studentId: me.studentId } : null;
    const sessions = own ? await this.db.personalSession.findMany({ where: { ...own, status: { in: ['ADMITTED', 'HELD'] }, startsAt: window }, orderBy: { startsAt: 'asc' }, select: { id: true, startsAt: true, endsAt: true, status: true, subject: { select: { name: true } }, teacher: { select: { fullName: true } }, student: { select: { user: { select: { fullName: true } } } } } }) : [];
    return { sessions: sessions.map((s) => ({ ...s, teacher: s.teacher.fullName, student: s.student.user.fullName })), lessons: lessons.map((l) => ({ ...l, teacher: names.get(l.teacherId) ?? '' })), events };
  }

  private async events(me: CurrentUser, window: { gte: Date; lt: Date }) {
    const student = me.studentId ? await this.db.student.findUnique({ where: { id: me.studentId }, select: { schoolId: true } }) : null;
    const schoolId = me.schoolId ?? student?.schoolId;
    return this.db.calendarEvent.findMany({ where: { startsAt: { lt: window.lt }, endsAt: { gte: window.gte }, ...(schoolId ? { OR: [{ schoolId: null }, { schoolId }] } : {}) }, orderBy: { startsAt: 'asc' } });
  }

  // ── Calendar ──

  @Need('calendar.manage') @Post('events')
  async addEvent(@Me() me: CurrentUser, @Body() body: unknown) {
    const input = parse(z.object({ kind: z.enum(['HOLIDAY', 'EXAM', 'PAYMENT', 'MEETING', 'OTHER']), title: text(150), startsOn: z.iso.date(), endsOn: z.iso.date() }).refine((e) => e.startsOn <= e.endsOn, { path: ['endsOn'], message: 'The end is before the start' }), body);
    return this.db.$transaction(async (tx) => {
      const event = await tx.calendarEvent.create({ data: { kind: input.kind, title: input.title, schoolId: me.schoolId, startsAt: kigaliTime(input.startsOn, 0), endsAt: new Date(kigaliTime(addDays(input.endsOn, 1), 0).getTime() - 1000) } });
      await audit(tx, me, 'event.created', 'CalendarEvent', event.id, { title: event.title });
      return event;
    });
  }

  @Need('calendar.manage') @Delete('events/:id') @HttpCode(204)
  async removeEvent(@Me() me: CurrentUser, @Param('id') id: string) {
    const { count } = await this.db.calendarEvent.deleteMany({ where: { id: parse(uuid, id), ...inSchool(me) } });
    if (!count) throw new NotFoundException();
    await audit(this.db, me, 'event.deleted', 'CalendarEvent', id);
  }

  // ── Rooms and availability ──

  @Need('timetable.manage') @Get('rooms')
  rooms(@Me() me: CurrentUser) {
    return this.db.room.findMany({ where: inSchool(me), orderBy: { name: 'asc' } });
  }

  @Need('timetable.manage') @Post('rooms')
  addRoom(@Me() me: CurrentUser, @Body() body: unknown) {
    const input = parse(z.object({ schoolId: uuid.optional(), name: text(60), capacity: z.number().int().min(1).max(5000) }), body);
    const schoolId = me.schoolId ?? input.schoolId;
    if (!schoolId) throw new BadRequestException('Choose a school');
    return this.db.room.create({ data: { ...input, schoolId } });
  }

  @Get('availability')
  async availability(@Me() me: CurrentUser) {
    if (me.role !== 'TEACHER') throw new ForbiddenException('Only teachers have availability');
    return this.db.teacherAvailability.findMany({ where: { teacherId: me.id }, orderBy: [{ day: 'asc' }, { startMin: 'asc' }] });
  }

  @Put('availability')
  async setAvailability(@Me() me: CurrentUser, @Body() body: unknown) {
    if (me.role !== 'TEACHER') throw new ForbiddenException('Only teachers have availability');
    const { periods } = parse(z.object({ periods: z.array(z.object({ day: z.number().int().min(1).max(7), startMin: minute, endMin: minute }).refine((p) => p.startMin < p.endMin, 'The end time must be after the start time')).max(50) }), body);
    await this.db.$transaction(async (tx) => {
      await tx.teacherAvailability.deleteMany({ where: { teacherId: me.id } });
      await tx.teacherAvailability.createMany({ data: periods.map((p) => ({ ...p, teacherId: me.id })) });
    });
    return this.availability(me);
  }

  // ── Timetable ──

  private async clashes(tx: Tx, slots: { startsAt: Date; endsAt: Date }[], who: { teacherId: string; classId: string; roomId: string | null }, ignoreId?: string) {
    await lockTeacher(tx, who.teacherId);
    const booked = await tx.personalSession.findMany({ where: { teacherId: who.teacherId, status: { in: [...TAKEN] }, startsAt: { lt: slots.at(-1)!.endsAt }, endsAt: { gt: slots[0]!.startsAt } }, select: { startsAt: true, endsAt: true } });
    const found = await tx.lesson.findMany({
      where: {
        status: { not: 'CANCELLED' }, ...(ignoreId ? { id: { not: ignoreId } } : {}),
        startsAt: { lt: slots.at(-1)!.endsAt }, endsAt: { gt: slots[0]!.startsAt },
        OR: [{ teacherId: who.teacherId }, { classId: who.classId }, ...(who.roomId ? [{ roomId: who.roomId }] : [])],
      },
      include: { class: { select: { name: true } }, subject: { select: { name: true } } },
    });
    const personal = slots.flatMap((s) => booked.filter((b) => b.startsAt < s.endsAt && b.endsAt > s.startsAt).map((b) => `The teacher has a personal session on ${dateLabel(b.startsAt)} at ${timeLabel(b.startsAt)}`));
    return [...personal, ...slots.flatMap((s) => found.filter((l) => l.startsAt < s.endsAt && l.endsAt > s.startsAt).map((l) => {
      const reason = l.teacherId === who.teacherId ? 'The teacher' : l.classId === who.classId ? 'The class' : 'The room';
      return `${reason} is busy on ${dateLabel(l.startsAt)} at ${timeLabel(l.startsAt)}: ${l.subject.name}, ${l.class.name}`;
    }))];
  }

  private async mustBeFree(teacherId: string, slots: { date: string; start: number; end: number }[]): Promise<void> {
    const periods = (await this.db.teacherAvailability.findMany({ where: { teacherId } })).map((p) => ({ day: p.day, start: p.startMin, end: p.endMin }));
    if (slots.some((s) => !isAvailable({ day: weekday(s.date), start: s.start, end: s.end }, periods))) throw new ConflictException('The teacher is not available at this time');
  }

  /** Adds a weekly lesson for a period. Holidays are skipped. Nothing is saved if one date clashes. */
  @Need('timetable.manage') @Post('lessons')
  async add(@Me() me: CurrentUser, @Body() body: unknown) {
    const input = parse(z.object({ classId: uuid, subjectId: uuid, teacherId: uuid, roomId: uuid.nullable().default(null), online: z.boolean(), from: z.iso.date(), to: z.iso.date(), start: minute, end: minute })
      .refine((l) => l.start < l.end && l.end - l.start <= 480, { path: ['end'], message: 'The end time must be after the start time, within 8 hours' })
      .refine((l) => l.from <= l.to && Date.parse(l.to) - Date.parse(l.from) <= 366 * 86_400_000, { path: ['to'], message: 'Check the dates' }), body);
    const group = await this.db.classGroup.findFirst({ where: { id: input.classId, ...inSchool(me) }, include: { _count: { select: { students: true } } } });
    if (!group) throw new NotFoundException('Class not found');
    if (!(await this.db.teacherAssignment.findFirst({ where: { classId: group.id, subjectId: input.subjectId, teacherId: input.teacherId } }))) throw new BadRequestException('Assign this teacher to the class and subject first');
    if (!input.online && !input.roomId) throw new BadRequestException('Choose a room, or make the lesson online');
    if (input.roomId) {
      const room = await this.db.room.findFirst({ where: { id: input.roomId, schoolId: group.schoolId } });
      if (!room) throw new BadRequestException('Choose a room of this school');
      if (room.capacity < group._count.students) throw new ConflictException(`This room has ${room.capacity} places and the class has ${group._count.students} students`);
    }
    const holidays = (await this.db.calendarEvent.findMany({ where: { kind: 'HOLIDAY', OR: [{ schoolId: null }, { schoolId: group.schoolId }] } }));
    const dates: string[] = [];
    for (let d = input.from; d <= input.to; d = addDays(d, 7)) dates.push(d);
    const open = dates.filter((d) => !holidays.some((h) => h.startsAt < kigaliTime(d, input.end) && h.endsAt > kigaliTime(d, input.start)));
    if (!open.length) throw new BadRequestException('Every date in this period is a holiday');
    if (kigaliTime(open[0]!, input.start) < new Date()) throw new BadRequestException('The first lesson is in the past');
    await this.mustBeFree(input.teacherId, [{ date: open[0]!, start: input.start, end: input.end }]);
    const slots = open.map((d) => ({ startsAt: kigaliTime(d, input.start), endsAt: kigaliTime(d, input.end) }));
    return this.db.$transaction(async (tx) => {
      const conflicts = await this.clashes(tx, slots, input);
      if (conflicts.length) throw new ConflictException({ message: conflicts[0], conflicts });
      const { count } = await tx.lesson.createMany({ data: slots.map((s) => ({ ...s, classId: group.id, subjectId: input.subjectId, teacherId: input.teacherId, roomId: input.roomId, online: input.online })) });
      await audit(tx, me, 'lessons.created', 'ClassGroup', group.id, { count, from: input.from, to: input.to });
      return { created: count, skippedHolidays: dates.filter((d) => !open.includes(d)) };
    });
  }

  private async tell(tx: Tx, lesson: { id: string; classId: string; teacherId: string }, template: string, vars: Record<string, string>): Promise<void> {
    const students = await tx.student.findMany({ where: { classId: lesson.classId, status: 'ACTIVE' }, select: { userId: true } });
    await this.notifier.send(tx, [lesson.teacherId, ...students.map((s) => s.userId)], template, vars, `${template}:${lesson.id}:${Date.now()}`);
  }

  @Need('timetable.manage') @Post('lessons/:id/cancel') @HttpCode(200)
  async cancel(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const { note } = parse(z.object({ note: text(300) }), body);
    const lesson = await this.lesson(me, id);
    return this.db.$transaction(async (tx) => {
      const { count } = await tx.lesson.updateMany({ where: { id: lesson.id, status: 'SCHEDULED' }, data: { status: 'CANCELLED', cancelNote: note } });
      if (!count) throw new ConflictException('This lesson was already held or cancelled');
      await audit(tx, me, 'lesson.cancelled', 'Lesson', lesson.id, { note });
      await this.tell(tx, lesson, 'lesson.cancelled', { subject: lesson.subject.name, date: dateLabel(lesson.startsAt), time: timeLabel(lesson.startsAt), note });
      return { status: 'CANCELLED' };
    });
  }

  @Need('timetable.manage') @Post('lessons/:id/move') @HttpCode(200)
  async move(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const input = parse(z.object({ date: z.iso.date(), start: minute, end: minute }).refine((l) => l.start < l.end, 'Check the times'), body);
    const lesson = await this.lesson(me, id);
    if (lesson.status !== 'SCHEDULED') throw new ConflictException('This lesson was already held or cancelled');
    const slot = { startsAt: kigaliTime(input.date, input.start), endsAt: kigaliTime(input.date, input.end) };
    if (slot.startsAt < new Date()) throw new BadRequestException('Choose a time in the future');
    await this.mustBeFree(lesson.teacherId, [input]);
    return this.db.$transaction(async (tx) => {
      const conflicts = await this.clashes(tx, [slot], lesson, lesson.id);
      if (conflicts.length) throw new ConflictException({ message: conflicts[0], conflicts });
      await tx.lesson.update({ where: { id: lesson.id }, data: slot });
      await audit(tx, me, 'lesson.moved', 'Lesson', lesson.id, { from: lesson.startsAt.toISOString(), to: slot.startsAt.toISOString() });
      await this.tell(tx, lesson, 'lesson.changed', { subject: lesson.subject.name, date: dateLabel(slot.startsAt), time: timeLabel(slot.startsAt) });
      return slot;
    });
  }

  // ── Attendance ──

  @Need('attendance.view', 'attendance.record') @Get('lessons/:id/register')
  async register(@Me() me: CurrentUser, @Param('id') id: string) {
    const lesson = await this.lesson(me, id);
    const [students, marks, visits] = await Promise.all([
      this.db.student.findMany({ where: { OR: [{ classId: lesson.classId, status: 'ACTIVE' }, { attendance: { some: { lessonId: lesson.id } } }] }, orderBy: { user: { fullName: 'asc' } }, select: { id: true, registrationNumber: true, user: { select: { fullName: true } } } }),
      this.db.attendance.findMany({ where: { lessonId: lesson.id } }),
      this.db.meetingVisit.findMany({ where: { meeting: { lessonId: lesson.id } } }),
    ]);
    return {
      lesson: { id: lesson.id, subject: lesson.subject.name, class: lesson.class.name, startsAt: lesson.startsAt, endsAt: lesson.endsAt, online: lesson.online, status: lesson.status },
      meeting: lesson.meeting && { startedAt: lesson.meeting.startedAt, endedAt: lesson.meeting.endedAt },
      students: students.map((s) => {
        const mark = marks.find((m) => m.studentId === s.id);
        const mine = visits.filter((v) => v.studentId === s.id);
        return {
          id: s.id, name: s.user.fullName, registrationNumber: s.registrationNumber, status: mark?.status ?? null, reason: mark?.reason ?? null,
          firstJoined: mine.length ? new Date(Math.min(...mine.map((v) => v.joinedAt.getTime()))) : null,
          minutesOnline: Math.round(mine.reduce((sum, v) => sum + ((v.leftAt ?? v.joinedAt).getTime() - v.joinedAt.getTime()), 0) / 60_000),
        };
      }),
    };
  }

  @Need('attendance.record') @Put('lessons/:id/register')
  async record(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const { marks } = parse(z.object({ marks: z.array(z.object({ studentId: uuid, status: z.enum(['PRESENT', 'ABSENT', 'LATE', 'EXCUSED']), reason: text(300).optional() })).min(1).max(2000) }), body);
    const lesson = await this.lesson(me, id);
    if (lesson.status === 'CANCELLED') throw new ConflictException('This lesson was cancelled');
    if (lesson.startsAt > new Date()) throw new ConflictException('This lesson has not started yet');
    const allowed = new Set((await this.db.student.findMany({ where: { id: { in: marks.map((m) => m.studentId) }, classId: lesson.classId }, select: { id: true } })).map((s) => s.id));
    if (marks.some((m) => !allowed.has(m.studentId))) throw new BadRequestException('A student is not in this class');
    await this.db.$transaction(async (tx) => {
      for (const m of marks) {
        const data = { status: m.status, reason: m.reason ?? null, recordedById: me.id, recordedAt: new Date() };
        await tx.attendance.upsert({ where: { lessonId_studentId: { lessonId: lesson.id, studentId: m.studentId } }, create: { lessonId: lesson.id, studentId: m.studentId, ...data }, update: data });
      }
      await tx.lesson.update({ where: { id: lesson.id }, data: { status: 'HELD' } });
      await audit(tx, me, 'attendance.recorded', 'Lesson', lesson.id, { count: marks.length });
    }, { timeout: 30_000 });
    return this.register(me, id);
  }

  @Need('learn') @Get('attendance/mine')
  async myAttendance(@Me() me: CurrentUser) {
    if (!me.studentId) return { counts: {}, lessons: [] };
    const rows = await this.db.attendance.findMany({ where: { studentId: me.studentId }, orderBy: { lesson: { startsAt: 'desc' } }, include: { lesson: { select: { startsAt: true, subject: { select: { name: true } } } } } });
    const counts: Record<string, number> = {};
    for (const r of rows) counts[r.status] = (counts[r.status] ?? 0) + 1;
    return { counts, lessons: rows.slice(0, 100).map((r) => ({ status: r.status, reason: r.reason, startsAt: r.lesson.startsAt, subject: r.lesson.subject.name })) };
  }

  // ── Online classes ──

  /** The teacher opens the class. Students can join only after that, and only their own class. */
  @Post('lessons/:id/join') @HttpCode(200)
  async join(@Me() me: CurrentUser, @Param('id') id: string) {
    const lesson = await this.lesson(me, id);
    if (me.role !== 'TEACHER' && me.role !== 'STUDENT' && me.role !== 'HEAD_OF_SCHOOL') throw new ForbiddenException('Your account is not allowed to do this');
    if (!lesson.online) throw new BadRequestException('This lesson is in a classroom');
    if (lesson.status === 'CANCELLED') throw new ConflictException('This lesson was cancelled');
    const now = Date.now();
    if (now < lesson.startsAt.getTime() - 15 * 60_000) throw new ConflictException('The class opens 15 minutes before it starts');
    if (now > lesson.endsAt.getTime() + 30 * 60_000 || lesson.meeting?.endedAt) throw new ConflictException('This class has ended');
    const server = await this.settings.get('meetings.server');
    if (!server) throw new ConflictException('Online classes are not connected yet. The Main Administrator can add the video server in settings.');
    if (me.role !== 'TEACHER' && !lesson.meeting?.startedAt) throw new ConflictException('The teacher has not opened the class yet. Please try again in a moment.');
    const meeting = await this.db.meeting.upsert({
      where: { lessonId: lesson.id }, update: {},
      create: { lessonId: lesson.id, title: `${lesson.subject.name}, ${lesson.class.name}`, roomName: `learnhub-${newToken()}`, startedAt: new Date() },
    });
    const visit = me.studentId ? await this.db.meetingVisit.create({ data: { meetingId: meeting.id, studentId: me.studentId, leftAt: new Date() } }) : null;
    return { url: `${server.replace(/\/$/, '')}/${meeting.roomName}`, title: meeting.title, visitId: visit?.id ?? null };
  }

  /** Sent once a minute while the class page is open, so a lost connection still leaves an honest time. */
  @Need('learn') @Post('visits/:id') @HttpCode(204)
  async stillHere(@Me() me: CurrentUser, @Param('id') id: string) {
    await this.db.meetingVisit.updateMany({ where: { id: parse(uuid, id), studentId: me.studentId ?? '', meeting: { endedAt: null } }, data: { leftAt: new Date() } });
  }

  @Post('lessons/:id/end') @HttpCode(200)
  async end(@Me() me: CurrentUser, @Param('id') id: string) {
    const lesson = await this.lesson(me, id);
    if (lesson.teacherId !== me.id) throw new ForbiddenException('Only the teacher can end the class');
    const { count } = await this.db.meeting.updateMany({ where: { lessonId: lesson.id, endedAt: null }, data: { endedAt: new Date() } });
    if (!count) throw new ConflictException('This class is not open');
    return { ended: true };
  }

  @Need('timetable.manage') @Get('terms')
  async terms() {
    const terms = await this.db.term.findMany({ where: { year: { current: true } }, orderBy: { number: 'asc' } });
    return terms.map((t) => ({ id: t.id, number: t.number, startsOn: day(t.startsOn), endsOn: day(t.endsOn) }));
  }
}
