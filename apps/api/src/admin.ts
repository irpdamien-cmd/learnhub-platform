import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { z } from 'zod';
import type { FastifyRequest } from 'fastify';
import { Auth, limit, Me, Need, Public } from './auth.js';
import { audit, type CurrentUser, Db, inSchool, parse, text, uuid } from './common.js';
import { config } from './config.js';
import { DEFAULTS, GRANTABLE } from './permissions.js';
import { isSettingKey, PUBLIC_SETTINGS, Settings, SETTINGS } from './settings.js';

const STAFF = ['HEAD_OF_SCHOOL', 'ACCOUNTANT', 'STUDENT_AFFAIRS', 'TEACHER'] as const;
const date = z.iso.date();

/** Open information for the website and the application form. */
@Controller('public')
export class PublicController {
  constructor(private readonly db: Db, private readonly settings: Settings) {}

  @Public() @Get('site')
  async site() {
    const [settings, combinations, schools, fees] = await Promise.all([
      this.settings.all([...PUBLIC_SETTINGS]),
      this.db.combination.findMany({ where: { open: true }, orderBy: [{ kind: 'asc' }, { code: 'asc' }], select: { id: true, code: true, name: true, kind: true, months: true, notice: true, subjects: { orderBy: { subject: { code: 'asc' } }, select: { subject: { select: { id: true, name: true } } } } } }),
      this.db.school.findMany({ where: { active: true }, orderBy: [{ kind: 'asc' }, { name: 'asc' }], select: { id: true, name: true, kind: true, district: true } }),
      this.db.feeItem.findMany({ where: { active: true, year: { current: true } }, orderBy: { createdAt: 'asc' }, select: { schoolKind: true, learnerType: true, combinationId: true, code: true, label: true, amount: true, frequency: true } }),
    ]);
    return { settings, combinations, schools, fees, demo: config.APP_ENV === 'development' || config.APP_ENV === 'demo' };
  }

  @Public() @Post('contact') @HttpCode(202)
  async contact(@Body() body: unknown, @Req() req: FastifyRequest) {
    await limit(this.db, `contact:${req.ip}`, 5, 3600);
    const data = parse(z.object({ name: text(120), email: z.email().max(200), phone: z.string().trim().max(20).optional(), message: text(4000) }), body);
    await this.db.enquiry.create({ data: { ...data, phone: data.phone || null } });
    return { message: 'Thank you. We have received your message and will reply by email.' };
  }

  /** Enquiries reach LearnHub itself, so partner schools do not see them. */
  private async ownSchool(me: CurrentUser): Promise<void> {
    if (me.schoolId && (await this.db.school.findUniqueOrThrow({ where: { id: me.schoolId } })).kind !== 'OWN') throw new ForbiddenException('Your account is not allowed to do this');
  }

  @Need('applications.review', 'settings.manage') @Get('enquiries')
  async enquiries(@Me() me: CurrentUser) {
    await this.ownSchool(me);
    return this.db.enquiry.findMany({ orderBy: [{ handledAt: { sort: 'desc', nulls: 'first' } }, { createdAt: 'desc' }], take: 200 });
  }

  @Need('applications.review', 'settings.manage') @Post('enquiries/:id/handled') @HttpCode(200)
  async handled(@Me() me: CurrentUser, @Param('id') id: string) {
    await this.ownSchool(me);
    return this.db.enquiry.update({ where: { id: parse(uuid, id) }, data: { handledAt: new Date(), handledById: me.id } });
  }
}

@Controller('admin')
export class AdminController {
  constructor(private readonly db: Db, private readonly settings: Settings, private readonly auth: Auth) {}

  // ── Schools ──

  @Need('schools.manage', 'users.manage', 'classes.manage') @Get('schools')
  schools(@Me() me: CurrentUser) {
    return this.db.school.findMany({ where: me.schoolId ? { id: me.schoolId } : {}, orderBy: { name: 'asc' }, include: { _count: { select: { students: true, users: true } } } });
  }

  @Need('schools.manage') @Post('schools')
  async addSchool(@Me() me: CurrentUser, @Body() body: unknown) {
    const data = parse(z.object({ code: z.string().regex(/^[A-Z0-9]{2,10}$/, 'Use 2 to 10 capital letters or digits'), name: text(120), kind: z.enum(['OWN', 'PARTNER']), district: text(60).optional(), phone: text(20).optional(), email: z.email().optional() }), body);
    return this.db.$transaction(async (tx) => {
      const school = await tx.school.create({ data: { ...data, district: data.district ?? null, phone: data.phone ?? null, email: data.email ?? null } });
      await audit(tx, me, 'school.created', 'School', school.id, { name: school.name, kind: school.kind });
      return school;
    });
  }

  @Need('schools.manage') @Patch('schools/:id')
  async editSchool(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const input = parse(z.object({ name: text(120).optional(), active: z.boolean().optional(), district: text(60).optional(), phone: text(20).optional(), email: z.email().optional() }).strict(), body);
    const data = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
    return this.db.$transaction(async (tx) => {
      await audit(tx, me, 'school.changed', 'School', parse(uuid, id), data as Record<string, string | boolean>);
      return tx.school.update({ where: { id }, data });
    });
  }

  // ── Accounts ──

  @Need('users.manage') @Get('users')
  users(@Query('role') role?: string, @Query('q') q = '') {
    return this.db.user.findMany({
      where: {
        ...(role ? { role: parse(z.enum(['MAIN_ADMIN', ...STAFF, 'STUDENT']), role) } : { role: { not: 'STUDENT' } }),
        ...(q ? { OR: [{ fullName: { contains: q, mode: 'insensitive' } }, { email: { contains: q, mode: 'insensitive' } }] } : {}),
      },
      orderBy: { fullName: 'asc' }, take: 200,
      select: { id: true, fullName: true, email: true, phone: true, role: true, status: true, mfaEnabled: true, lastLoginAt: true, school: { select: { id: true, name: true } } },
    });
  }

  @Need('users.manage') @Post('users')
  async addUser(@Me() me: CurrentUser, @Body() body: unknown) {
    const input = parse(z.object({ email: z.email().transform((e) => e.toLowerCase()), fullName: text(120), phone: text(20).optional(), role: z.enum(['MAIN_ADMIN', ...STAFF]), schoolId: uuid.nullable() }), body);
    if (input.role === 'MAIN_ADMIN' ? input.schoolId !== null : input.schoolId === null && input.role !== 'ACCOUNTANT') {
      throw new BadRequestException(input.role === 'MAIN_ADMIN' ? 'A Main Administrator does not belong to one school' : 'Choose the school this person works for');
    }
    return this.db.$transaction(async (tx) => {
      const user = await this.auth.invite(tx, input);
      await audit(tx, me, 'user.created', 'User', user.id, { role: user.role, schoolId: user.schoolId });
      return { id: user.id };
    });
  }

  @Need('users.manage') @Patch('users/:id')
  async editUser(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const input = parse(z.object({ status: z.enum(['ACTIVE', 'SUSPENDED', 'DEACTIVATED']).optional(), role: z.enum(STAFF).optional(), schoolId: uuid.optional(), resetMfa: z.literal(true).optional(), email: z.email('Enter a valid email address').max(200).transform((e) => e.toLowerCase()).optional() }).strict(), body);
    const user = await this.db.user.findUnique({ where: { id: parse(uuid, id) } });
    if (!user) throw new NotFoundException();
    if (user.id === me.id) throw new ForbiddenException('You cannot change your own access');
    if (user.status === 'PENDING_EMAIL' && input.status === 'ACTIVE') throw new ConflictException('This person has not confirmed their email yet');
    if ((user.role === 'STUDENT' || user.role === 'MAIN_ADMIN') && (input.role || input.schoolId)) throw new BadRequestException('The role or school of this account cannot be changed here');
    if (input.email && input.email !== user.email && (await this.db.user.findUnique({ where: { email: input.email } }))) throw new ConflictException({ message: 'Another account already uses this email', fields: { email: 'Another account already uses this email' } });
    return this.db.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { ...(input.status ? { status: input.status } : {}), ...(input.role ? { role: input.role } : {}), ...(input.schoolId ? { schoolId: input.schoolId } : {}), ...(input.resetMfa ? { mfaEnabled: false, mfaSecret: null, mfaLastStep: null } : {}), ...(input.email ? { email: input.email } : {}) },
      });
      // Any change to access signs the person out everywhere.
      await tx.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
      await audit(tx, me, 'user.changed', 'User', user.id, { from: { status: user.status, role: user.role, schoolId: user.schoolId, ...(input.email ? { email: user.email } : {}) }, to: JSON.parse(JSON.stringify(input)) });
      return { ok: true };
    });
  }

  // ── Settings and audit ──

  @Need('settings.manage') @Get('settings')
  async getSettings() {
    return { values: await this.settings.all(), grantable: GRANTABLE, defaults: DEFAULTS };
  }

  @Need('settings.manage') @Put('settings/:key')
  async putSetting(@Me() me: CurrentUser, @Param('key') key: string, @Body() body: unknown) {
    if (!isSettingKey(key)) throw new NotFoundException('Unknown setting');
    const { value } = parse(z.object({ value: SETTINGS[key] }), body);
    if (key === 'roles.permissions') {
      for (const [role, list] of Object.entries(value as Record<string, string[]>)) {
        const bad = list.filter((p) => !(GRANTABLE as readonly string[]).includes(p) || p === 'learn');
        if (bad.length || !(STAFF as readonly string[]).includes(role)) throw new BadRequestException(`These cannot be granted to ${role}: ${bad.join(', ')}`);
      }
    }
    const before = await this.settings.get(key);
    const json = JSON.parse(JSON.stringify({ from: before, to: value }));
    await this.db.$transaction(async (tx) => {
      await tx.setting.upsert({ where: { key }, create: { key, value: json.to }, update: { value: json.to } });
      await audit(tx, me, 'setting.changed', 'Setting', key, json);
    });
    this.settings.forget();
    return { key, value };
  }

  @Need('audit.view') @Get('audit')
  async auditLog(@Query() query: unknown) {
    const q = parse(z.object({ before: z.coerce.bigint().optional(), action: z.string().max(60).optional() }), query);
    const rows = await this.db.auditLog.findMany({ where: { ...(q.before ? { id: { lt: q.before } } : {}), ...(q.action ? { action: { startsWith: q.action } } : {}) }, orderBy: { id: 'desc' }, take: 100 });
    const people = new Map((await this.db.user.findMany({ where: { id: { in: rows.flatMap((r) => r.actorId ?? []) } }, select: { id: true, fullName: true, role: true } })).map((u) => [u.id, u]));
    return rows.map((r) => ({ ...r, id: r.id.toString(), actor: r.actorId ? (people.get(r.actorId) ?? null) : null }));
  }
}

@Controller('catalogue')
export class CatalogueController {
  constructor(private readonly db: Db) {}

  @Get()
  async all() {
    const [subjects, combinations, years] = await Promise.all([
      this.db.subject.findMany({ orderBy: { code: 'asc' }, include: { chapters: { orderBy: { number: 'asc' } } } }),
      this.db.combination.findMany({ orderBy: [{ kind: 'asc' }, { code: 'asc' }], include: { subjects: { select: { subject: { select: { id: true, code: true, name: true } } } } } }),
      this.db.academicYear.findMany({ orderBy: { startsOn: 'desc' }, include: { terms: { orderBy: { number: 'asc' } } } }),
    ]);
    return { subjects, combinations, years };
  }

  @Need('catalogue.manage') @Post('subjects')
  addSubject(@Me() me: CurrentUser, @Body() body: unknown) {
    const data = parse(z.object({ code: z.string().regex(/^[A-Z]{2,6}\d{3}$/, 'For example MATH001'), name: text(80) }), body);
    return this.db.$transaction(async (tx) => {
      const subject = await tx.subject.create({ data });
      await audit(tx, me, 'subject.created', 'Subject', subject.id, data);
      return subject;
    });
  }

  @Need('catalogue.manage') @Post('subjects/:id/chapters')
  addChapter(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const data = parse(z.object({ number: z.number().int().min(1).max(200), title: text(150) }), body);
    return this.db.$transaction(async (tx) => {
      const chapter = await tx.chapter.create({ data: { ...data, subjectId: parse(uuid, id) } });
      await audit(tx, me, 'chapter.created', 'Chapter', chapter.id, data);
      return chapter;
    });
  }

  @Need('catalogue.manage') @Post('combinations')
  addCombination(@Me() me: CurrentUser, @Body() body: unknown) {
    const { subjectIds, ...data } = parse(z.object({ code: text(20), name: text(150), kind: z.enum(['A_LEVEL', 'TVET', 'O_LEVEL', 'PRIMARY', 'PROFESSIONAL']), months: z.number().int().min(1).max(60).nullable(), nesaCode: text(10).nullable(), notice: text(500).nullable(), subjectIds: z.array(uuid) }), body);
    return this.db.$transaction(async (tx) => {
      const combination = await tx.combination.create({ data: { ...data, subjects: { create: subjectIds.map((subjectId) => ({ subjectId })) } } });
      await audit(tx, me, 'combination.created', 'Combination', combination.id, { code: data.code });
      return combination;
    });
  }

  @Need('catalogue.manage') @Patch('combinations/:id')
  editCombination(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const { subjectIds, ...input } = parse(z.object({ open: z.boolean().optional(), name: text(150).optional(), months: z.number().int().min(1).max(60).nullable().optional(), nesaCode: text(10).nullable().optional(), notice: text(500).nullable().optional(), subjectIds: z.array(uuid).optional() }).strict(), body);
    const data = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
    return this.db.$transaction(async (tx) => {
      if (subjectIds) await tx.combinationSubject.deleteMany({ where: { combinationId: parse(uuid, id) } });
      const combination = await tx.combination.update({ where: { id: parse(uuid, id) }, data: { ...data, ...(subjectIds ? { subjects: { create: subjectIds.map((subjectId) => ({ subjectId })) } } : {}) } });
      await audit(tx, me, 'combination.changed', 'Combination', id, JSON.parse(JSON.stringify({ ...data, subjectIds })));
      return combination;
    });
  }

  @Need('settings.manage') @Post('years')
  addYear(@Me() me: CurrentUser, @Body() body: unknown) {
    const input = parse(z.object({ name: text(20), current: z.boolean(), terms: z.array(z.object({ startsOn: date, endsOn: date })).min(1).max(4) }), body);
    input.terms.forEach((t, i) => {
      if (t.startsOn >= t.endsOn || (i > 0 && t.startsOn <= input.terms[i - 1]!.endsOn)) throw new BadRequestException(`Term ${i + 1} has dates that overlap or are in the wrong order`);
    });
    return this.db.$transaction(async (tx) => {
      const previous = await tx.academicYear.findFirst({ where: { current: true }, include: { fees: { where: { active: true } } } });
      if (input.current) await tx.academicYear.updateMany({ where: { current: true }, data: { current: false } });
      const year = await tx.academicYear.create({
        data: {
          name: input.name, current: input.current, startsOn: new Date(input.terms[0]!.startsOn), endsOn: new Date(input.terms.at(-1)!.endsOn),
          terms: { create: input.terms.map((t, i) => ({ number: i + 1, startsOn: new Date(t.startsOn), endsOn: new Date(t.endsOn) })) },
          // Prices carry over so that the new year is never without fees.
          fees: { create: (previous?.fees ?? []).map(({ schoolKind, learnerType, combinationId, code, label, amount, frequency }) => ({ schoolKind, learnerType, combinationId, code, label, amount, frequency })) },
        },
        include: { terms: true },
      });
      await audit(tx, me, 'year.created', 'AcademicYear', year.id, { name: year.name, current: year.current });
      return year;
    });
  }
}

@Controller('classes')
export class ClassesController {
  constructor(private readonly db: Db) {}

  @Get()
  async list(@Me() me: CurrentUser) {
    if (!['classes.manage', 'students.manage', 'attendance.view', 'marks.view', 'timetable.manage'].some((p) => me.permissions.has(p as never))) throw new ForbiddenException('Your account is not allowed to do this');
    return this.db.classGroup.findMany({
      where: { ...inSchool(me), year: { current: true }, ...(me.role === 'TEACHER' ? { assignments: { some: { teacherId: me.id } } } : {}) },
      orderBy: { name: 'asc' },
      include: {
        combination: { select: { id: true, code: true, name: true } }, school: { select: { id: true, name: true } }, _count: { select: { students: true } },
        assignments: { ...(me.role === 'TEACHER' ? { where: { teacherId: me.id } } : {}), include: { subject: { select: { id: true, code: true, name: true } }, teacher: { select: { id: true, fullName: true } } } },
      },
    });
  }

  @Need('classes.manage') @Post()
  async add(@Me() me: CurrentUser, @Body() body: unknown) {
    const input = parse(z.object({ schoolId: uuid.optional(), combinationId: uuid, name: text(60), programme: z.enum(['DAY', 'ONLINE', 'WEEKEND', 'EVENING', 'HOME_OUTREACH']), capacity: z.number().int().min(1).max(2000) }), body);
    const schoolId = me.schoolId ?? input.schoolId;
    if (!schoolId) throw new BadRequestException('Choose a school');
    const year = await this.db.academicYear.findFirst({ where: { current: true } });
    if (!year) throw new ConflictException('Add the academic year first');
    return this.db.$transaction(async (tx) => {
      const group = await tx.classGroup.create({ data: { ...input, schoolId, yearId: year.id } });
      await audit(tx, me, 'class.created', 'ClassGroup', group.id, { name: group.name });
      return group;
    });
  }

  @Need('classes.manage') @Post(':id/teachers')
  async assign(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const { teacherId, subjectId } = parse(z.object({ teacherId: uuid, subjectId: uuid }), body);
    const group = await this.db.classGroup.findFirst({ where: { id: parse(uuid, id), ...inSchool(me) }, include: { combination: { include: { subjects: true } } } });
    if (!group) throw new NotFoundException('Class not found');
    const teacher = await this.db.user.findFirst({ where: { id: teacherId, role: 'TEACHER', status: 'ACTIVE', schoolId: group.schoolId } });
    if (!teacher) throw new BadRequestException('Choose an active teacher from this school');
    if (!group.combination.subjects.some((s) => s.subjectId === subjectId)) throw new BadRequestException('This subject is not part of the class combination');
    return this.db.$transaction(async (tx) => {
      const row = await tx.teacherAssignment.create({ data: { classId: group.id, teacherId, subjectId } });
      await audit(tx, me, 'teacher.assigned', 'TeacherAssignment', row.id, { classId: group.id, teacherId, subjectId });
      return row;
    });
  }

  @Need('classes.manage') @Post('assignments/:id/remove') @HttpCode(204)
  async unassign(@Me() me: CurrentUser, @Param('id') id: string) {
    const row = await this.db.teacherAssignment.findFirst({ where: { id: parse(uuid, id), class: inSchool(me) } });
    if (!row) throw new NotFoundException();
    await this.db.$transaction(async (tx) => {
      await tx.teacherAssignment.delete({ where: { id: row.id } });
      await audit(tx, me, 'teacher.unassigned', 'TeacherAssignment', row.id, { classId: row.classId, teacherId: row.teacherId });
    });
  }

  @Need('classes.manage', 'teachers.view', 'timetable.manage') @Get('teachers')
  teachers(@Me() me: CurrentUser) {
    return this.db.user.findMany({
      where: { role: 'TEACHER', status: 'ACTIVE', ...inSchool(me) }, orderBy: { fullName: 'asc' },
      select: { id: true, fullName: true, schoolId: true, school: { select: { name: true } }, availability: true, assignments: { select: { class: { select: { name: true } }, subject: { select: { name: true } } } } },
    });
  }
}

@Controller('students')
export class StudentsController {
  constructor(private readonly db: Db) {}

  @Need('students.view', 'marks.view') @Get()
  async list(@Me() me: CurrentUser, @Query() query: unknown) {
    const q = parse(z.object({ q: z.string().max(80).default(''), classId: uuid.optional(), unassigned: z.literal('1').optional() }), query);
    const rows = await this.db.student.findMany({
      where: {
        ...inSchool(me), ...(q.classId ? { classId: q.classId } : {}), ...(q.unassigned ? { classId: null, status: 'ACTIVE' } : {}),
        ...(me.role === 'TEACHER' ? { class: { assignments: { some: { teacherId: me.id } } } } : {}),
        ...(q.q ? { OR: [{ registrationNumber: { contains: q.q, mode: 'insensitive' } }, { user: { fullName: { contains: q.q, mode: 'insensitive' } } }] } : {}),
      },
      orderBy: { user: { fullName: 'asc' } }, take: 300,
      select: {
        id: true, registrationNumber: true, status: true, learnerType: true, subjectIds: true, school: { select: { name: true } }, combination: { select: { id: true, code: true, subjects: { select: { subject: { select: { id: true, name: true } } } } } }, class: { select: { id: true, name: true } },
        user: { select: { fullName: true, photoKey: true, application: { select: { _count: { select: { documents: { where: { type: 'PASSPORT_PHOTO', status: { not: 'REJECTED' }, mime: { in: ['image/png', 'image/jpeg'] } } } } } } } } },
      },
    });
    return rows.map(({ user: { photoKey, application, fullName }, ...s }) => ({ ...s, user: { fullName }, hasPhoto: photoKey !== null || (application?._count.documents ?? 0) > 0 }));
  }

  @Need('students.manage') @Patch(':id')
  async edit(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const input = parse(z.object({ classId: uuid.nullable().optional(), status: z.enum(['ACTIVE', 'SUSPENDED', 'COMPLETED', 'WITHDRAWN']).optional(), subjectIds: z.array(uuid).max(20).optional() }).strict(), body);
    const student = await this.db.student.findFirst({ where: { id: parse(uuid, id), ...inSchool(me) } });
    if (!student) throw new NotFoundException('Student not found');
    if (input.status && !student.registrationNumber) throw new ConflictException('This student is not registered yet');
    return this.db.$transaction(async (tx) => {
      if (input.classId) {
        await tx.$queryRaw`SELECT id FROM "ClassGroup" WHERE id = ${input.classId}::uuid FOR UPDATE`;
        const group = await tx.classGroup.findFirst({ where: { id: input.classId, schoolId: student.schoolId, combinationId: student.combinationId }, include: { _count: { select: { students: true } } } });
        if (!group) throw new BadRequestException('Choose a class for the same school and combination');
        if (student.classId !== group.id && group._count.students >= group.capacity) throw new ConflictException('This class is full');
      }
      if (input.subjectIds?.length && (await tx.combinationSubject.count({ where: { combinationId: student.combinationId, subjectId: { in: input.subjectIds } } })) !== new Set(input.subjectIds).size) {
        throw new BadRequestException('Choose subjects of this student’s course');
      }
      await audit(tx, me, 'student.changed', 'Student', student.id, { from: { classId: student.classId, status: student.status, subjectIds: student.subjectIds }, to: JSON.parse(JSON.stringify(input)) });
      return tx.student.update({ where: { id: student.id }, data: { ...(input.status ? { status: input.status } : {}), ...(input.classId !== undefined ? { classId: input.classId } : {}), ...(input.subjectIds ? { subjectIds: [...new Set(input.subjectIds)] } : {}) } });
    });
  }

  @Need('students.correct_number') @Post(':id/registration-number') @HttpCode(200)
  async correctNumber(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const input = parse(z.object({ registrationNumber: text(40), reason: text(500) }), body);
    const student = await this.db.student.findUnique({ where: { id: parse(uuid, id) } });
    if (!student?.registrationNumber) throw new NotFoundException('This student has no registration number to correct');
    return this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('learnhub.correct_registration', 'on', true)`;
      await tx.student.update({ where: { id: student.id }, data: { registrationNumber: input.registrationNumber } });
      await audit(tx, me, 'student.number_corrected', 'Student', student.id, { from: student.registrationNumber, to: input.registrationNumber, reason: input.reason });
      return { registrationNumber: input.registrationNumber };
    });
  }
}
