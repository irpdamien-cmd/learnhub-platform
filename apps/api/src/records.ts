import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Injectable, NotFoundException, Param, Post, Query, Req, Res, StreamableFile } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { stat } from 'node:fs/promises';
import { z } from 'zod';
import { currentAgreement } from './agreements.js';
import { Me, Need } from './auth.js';
import { audit, type CurrentUser, Db, formatKigali, inSchool, parse, text, uuid } from './common.js';
import type { Prisma } from './generated/prisma/client.js';
import { agreementPdf, registrationPdf, type RegistrationForm } from './pdf.js';
import { LEARNER_NAMES } from './learners.js';
import { Settings } from './settings.js';
import { disposition, Storage } from './storage.js';

const PHOTO_MAX = 5 * 1048576;
const longDate = (d: Date) => formatKigali(d, { dateStyle: 'long' });
export const ROLE_NAMES = { MAIN_ADMIN: 'Main Administrator', HEAD_OF_SCHOOL: 'Head of School', ACCOUNTANT: 'Accountant', STUDENT_AFFAIRS: 'Student Affairs', TEACHER: 'Teacher', STUDENT: 'Student' } as const;
const PROGRAMMES: Record<string, string> = { DAY: 'Day', ONLINE: 'Online', WEEKEND: 'Weekend', EVENING: 'Evening', HOME_OUTREACH: 'Home outreach' };

/** Profile pictures and the registration form. */
@Injectable()
export class People {
  constructor(private readonly db: Db, private readonly storage: Storage, private readonly settings: Settings) {}

  /** The picture the person added to the account, or else the passport photo of the application. */
  async photo(userId: string): Promise<{ path: string; key: string; mime: string } | null> {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { photoKey: true, photoMime: true, application: { select: { documents: { where: { type: 'PASSPORT_PHOTO', status: { not: 'REJECTED' }, mime: { in: ['image/png', 'image/jpeg'] } }, orderBy: { uploadedAt: 'desc' }, take: 1 } } } },
    });
    const document = user?.application?.documents[0];
    const key = user?.photoKey ?? document?.storageKey;
    if (!key) return null;
    const path = this.storage.path(key);
    if (!(await stat(path).catch(() => null))) return null;
    return { path, key, mime: (user?.photoKey ? user.photoMime : document?.mime) ?? 'image/jpeg' };
  }

  async form(where: Prisma.ApplicationWhereInput): Promise<{ id: string; name: string; file: Buffer }> {
    const app = await this.db.application.findFirst({
      where, include: { user: { include: { student: { include: { class: true, school: true, combination: true } } } }, school: true, combination: true, documents: { orderBy: { uploadedAt: 'asc' } } },
    });
    if (!app) throw new NotFoundException('Application not found');
    const student = app.user.student;
    const p = app.personal as Record<string, string | undefined>;
    const g = app.guardian as Record<string, string | undefined>;
    const a = app.academic as Record<string, string | number | boolean | undefined>;
    const school = student?.school ?? app.school;
    const course = student?.combination ?? app.combination;
    const form: RegistrationForm = {
      institution: await this.settings.all(), photo: (await this.photo(app.userId))?.path ?? null, title: 'Student registration form',
      sections: [
        {
          title: 'Personal identification',
          items: [
            ['Full name', p.fullName ?? app.user.fullName], ['Date of birth', p.birthDate ? longDate(new Date(p.birthDate)) : ''], ['Gender', { FEMALE: 'Female', MALE: 'Male' }[p.gender ?? ''] ?? ''],
            ['Nationality', p.nationality ?? ''], [p.idType === 'PASSPORT' ? 'Passport number' : 'National ID number', p.idNumber ?? ''],
            ['Registered as', app.learnerType ? LEARNER_NAMES[student?.learnerType ?? app.learnerType] : ''],
          ],
        },
        {
          title: 'Address and contact',
          items: [
            ['Mobile number', p.phone ?? ''], ['Other number', p.otherPhone ?? ''], ['Email', app.user.email], ['Province', p.province ?? ''],
            ['District', p.district ?? ''], ['Sector', p.sector ?? ''], ['Cell', p.cell ?? ''], ['Village', p.village ?? ''],
          ],
        },
        {
          title: 'Parent or guardian',
          items: [['Name', g.fullName ?? ''], ['Relationship', g.relationship ?? ''], ['Address', g.address ?? ''], ['Mobile number', g.phone ?? ''], ['Other number', g.otherPhone ?? ''], ['Email', g.email ?? '']],
        },
        {
          title: 'School background',
          items: app.learnerType === 'PRIMARY' ? [['School', String(a.previousSchool ?? '')]]
            : app.learnerType === 'PROFESSIONAL' ? [['Highest education', String(a.education ?? '')], ['Work', String(a.occupation ?? '')]]
            : app.learnerType === 'SECONDARY' ? [['School', String(a.previousSchool ?? '')], ['Class at school', String(a.currentClass ?? '')], ['O-Level finished', String(a.oLevelYear ?? '')], ['O-Level index', String(a.oLevelIndex ?? '')], ['National exam year', String(a.examYear ?? '')]] : [
            ['Previous school', String(a.previousSchool ?? '')], ['Highest level', a.highestLevel === 'A_LEVEL' ? 'A-Level' : a.highestLevel ? 'O-Level' : ''], ['O-Level finished', String(a.oLevelYear ?? '')], ['O-Level index', String(a.oLevelIndex ?? '')],
            ['A-Level finished', String(a.aLevelYear ?? '')], ['A-Level course', String(a.aLevelCombination ?? '')], ['National exam year', String(a.examYear ?? '')],
          ],
        },
        {
          title: 'Learning details',
          items: [
            ['Student ID', student?.registrationNumber ?? 'Not issued yet'], ['Application', app.reference ?? 'Draft'], ['School', school?.name ?? ''], ['Class', student?.class?.name ?? ''],
            ['Course', course ? `${course.name} (${course.code})` : ''], ['Programme', PROGRAMMES[app.programme ?? ''] ?? ''], ['Applied on', app.submittedAt ? longDate(app.submittedAt) : ''], ['Registered on', student?.registeredAt ? longDate(student.registeredAt) : ''],
          ],
        },
      ],
      footer: `Filled in from the student's LearnHub application on ${formatKigali(new Date(), { dateStyle: 'long', timeStyle: 'short' })}. Documents received: ${app.documents.filter((d) => d.status !== 'REJECTED').map((d) => d.type.toLowerCase().replaceAll('_', ' ')).join(', ') || 'none'}.`,
    };
    return { id: app.id, name: `registration-form-${(student?.registrationNumber ?? app.reference ?? 'draft').replace(/\W+/g, '-')}.pdf`, file: await registrationPdf(form) };
  }
}

@Controller('records')
export class RecordsController {
  constructor(private readonly db: Db, private readonly people: People, private readonly storage: Storage, private readonly settings: Settings) {}

  private async picture(userId: string, res: FastifyReply) {
    const photo = await this.people.photo(userId);
    if (!photo) throw new NotFoundException('No photo yet');
    res.header('cache-control', 'private, no-cache');
    return new StreamableFile(this.storage.read(photo.key), { type: photo.mime });
  }

  // ── Photo ──

  @Get('photo')
  myPhoto(@Me() me: CurrentUser, @Res({ passthrough: true }) res: FastifyReply) {
    return this.picture(me.id, res);
  }

  @Post('photo')
  async setPhoto(@Me() me: CurrentUser, @Req() req: FastifyRequest) {
    const part = await req.file({ limits: { fileSize: PHOTO_MAX, files: 1 } });
    if (!part) throw new BadRequestException('Choose a photo');
    const saved = await this.storage.save('photos', part, ['image/png', 'image/jpeg'], PHOTO_MAX);
    const before = await this.db.user.findUniqueOrThrow({ where: { id: me.id }, select: { photoKey: true } });
    await this.db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: me.id }, data: { photoKey: saved.key, photoMime: saved.mime } });
      await audit(tx, me, 'photo.changed', 'User', me.id);
    });
    if (before.photoKey) await this.storage.remove(before.photoKey);
    return { ok: true };
  }

  @Need('students.records') @Get('students/:id/photo')
  async studentPhoto(@Me() me: CurrentUser, @Param('id') id: string, @Res({ passthrough: true }) res: FastifyReply) {
    const student = await this.db.student.findFirst({ where: { id: parse(uuid, id), ...inSchool(me) }, select: { userId: true } });
    if (!student) throw new NotFoundException('Student not found');
    return this.picture(student.userId, res);
  }

  // ── Registration form ──

  private send(res: FastifyReply, name: string, file: Buffer) {
    res.header('content-disposition', disposition('attachment', name));
    return new StreamableFile(file, { type: 'application/pdf' });
  }

  @Need('learn') @Get('registration-form')
  async myForm(@Me() me: CurrentUser, @Res({ passthrough: true }) res: FastifyReply) {
    const { name, file } = await this.people.form({ userId: me.id });
    return this.send(res, name, file);
  }

  @Need('students.records') @Get('students/:id/registration-form')
  async studentForm(@Me() me: CurrentUser, @Param('id') id: string, @Res({ passthrough: true }) res: FastifyReply) {
    const form = await this.people.form({ user: { student: { id: parse(uuid, id), ...inSchool(me) } } });
    await audit(this.db, me, 'registration_form.downloaded', 'Application', form.id);
    return this.send(res, form.name, form.file);
  }

  @Need('applications.review') @Get('applications/:id/registration-form')
  async applicantForm(@Me() me: CurrentUser, @Param('id') id: string, @Res({ passthrough: true }) res: FastifyReply) {
    const form = await this.people.form({ id: parse(uuid, id), status: { not: 'DRAFT' }, ...inSchool(me) });
    await audit(this.db, me, 'registration_form.downloaded', 'Application', form.id);
    return this.send(res, form.name, form.file);
  }

  // ── Agreement ──

  @Get('agreement')
  agreement(@Me() me: CurrentUser) {
    return currentAgreement(this.db, me);
  }

  /** Choosing "I agree" is the signature, so the exact version that was on screen must be named. */
  @Post('agreement/sign') @HttpCode(200)
  async sign(@Me() me: CurrentUser, @Body() body: unknown, @Req() req: FastifyRequest) {
    const input = parse(z.object({ agreementId: uuid, agree: z.literal(true, 'Tick the box to agree') }), body);
    const now = await currentAgreement(this.db, me);
    if (now?.id !== input.agreementId) throw new ConflictException('The agreement has changed. Please read the new version.');
    if (now.signature) throw new ConflictException('You have already signed this agreement');
    return this.db.$transaction(async (tx) => {
      const signature = await tx.agreementSignature.create({ data: { agreementId: now.id, userId: me.id, fullName: me.fullName, ip: req.ip } });
      await audit(tx, me, 'agreement.signed', 'Agreement', now.id, { version: now.version }, req.ip);
      return { signedAt: signature.signedAt };
    });
  }

  private async agreementFile(res: FastifyReply, agreement: { id: string; title: string; version: number; body: string }, userId: string) {
    const signature = await this.db.agreementSignature.findUnique({ where: { agreementId_userId: { agreementId: agreement.id, userId } }, include: { user: { select: { role: true } } } });
    const file = await agreementPdf({
      institution: await this.settings.all(), title: agreement.title, version: agreement.version, body: agreement.body,
      signed: signature && { name: signature.fullName, role: ROLE_NAMES[signature.user.role], at: formatKigali(signature.signedAt, { dateStyle: 'long', timeStyle: 'short' }), id: signature.id },
    });
    return this.send(res, `${agreement.title.toLowerCase().replace(/\W+/g, '-')}-v${agreement.version}.pdf`, file);
  }

  @Get('agreement/pdf')
  async myAgreement(@Me() me: CurrentUser, @Res({ passthrough: true }) res: FastifyReply) {
    const now = await currentAgreement(this.db, me);
    if (!now) throw new NotFoundException('There is no agreement yet');
    return this.agreementFile(res, now, me.id);
  }

  /** Who has signed. Heads and student affairs see their own school; the Main Administrator sees everyone. */
  @Need('students.records') @Get('agreements')
  async signatures(@Me() me: CurrentUser, @Query() query: unknown) {
    const { audience, q } = parse(z.object({ audience: z.enum(['STUDENT', 'TEACHER', 'STAFF']).default('STUDENT'), q: z.string().max(80).default('') }), query);
    const latest = await this.db.agreement.findFirst({ where: { audience }, orderBy: { version: 'desc' } });
    const roles = audience === 'STUDENT' ? ['STUDENT' as const] : audience === 'TEACHER' ? ['TEACHER' as const] : (['MAIN_ADMIN', 'HEAD_OF_SCHOOL', 'ACCOUNTANT', 'STUDENT_AFFAIRS'] as const);
    const school = me.schoolId ? (audience === 'STUDENT' ? { student: { schoolId: me.schoolId } } : { schoolId: me.schoolId }) : audience === 'STUDENT' ? { student: { isNot: null } } : {};
    const users = await this.db.user.findMany({
      where: { role: { in: [...roles] }, status: 'ACTIVE', ...school, ...(q ? { fullName: { contains: q, mode: 'insensitive' } } : {}) }, orderBy: { fullName: 'asc' }, take: 300,
      select: { id: true, fullName: true, role: true, student: { select: { registrationNumber: true } }, signatures: { where: { agreementId: latest?.id ?? '00000000-0000-0000-0000-000000000000' }, select: { signedAt: true } } },
    });
    return { agreement: latest, people: users.map(({ signatures: s, ...u }) => ({ ...u, signedAt: s[0]?.signedAt ?? null })) };
  }

  @Need('students.records') @Get('agreements/:userId/pdf')
  async signedAgreement(@Me() me: CurrentUser, @Param('userId') userId: string, @Res({ passthrough: true }) res: FastifyReply) {
    const user = await this.db.user.findFirst({ where: { id: parse(uuid, userId), ...(me.schoolId ? { OR: [{ schoolId: me.schoolId }, { student: { schoolId: me.schoolId } }] } : {}) } });
    if (!user) throw new NotFoundException('Person not found');
    const signature = await this.db.agreementSignature.findFirst({ where: { userId: user.id }, orderBy: { signedAt: 'desc' }, include: { agreement: true } });
    if (!signature) throw new NotFoundException('This person has not signed yet');
    return this.agreementFile(res, signature.agreement, user.id);
  }

  /** A changed text is a new version, and everyone it concerns is asked to agree again. */
  @Need('settings.manage') @Post('agreements')
  async publish(@Me() me: CurrentUser, @Body() body: unknown) {
    const input = parse(z.object({ audience: z.enum(['STUDENT', 'TEACHER', 'STAFF']), title: text(150), body: text(30_000) }), body);
    return this.db.$transaction(async (tx) => {
      const last = await tx.agreement.findFirst({ where: { audience: input.audience }, orderBy: { version: 'desc' } });
      const agreement = await tx.agreement.create({ data: { ...input, version: (last?.version ?? 0) + 1, createdById: me.id } });
      await audit(tx, me, 'agreement.published', 'Agreement', agreement.id, { audience: input.audience, version: agreement.version });
      return agreement;
    });
  }
}
