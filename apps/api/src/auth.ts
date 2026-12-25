import {
  Body, CanActivate, ConflictException, Controller, createParamDecorator, Delete, type ExecutionContext, ForbiddenException,
  Get, HttpCode, HttpException, Injectable, NotFoundException, Param, Post, Req, Res, SetMetadata, UnauthorizedException,
  BadRequestException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { argon2 as argon2Callback, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Secret, TOTP } from 'otpauth';
import { z } from 'zod';
import { currentAgreement } from './agreements.js';
import { audit, type AuthedRequest, type CurrentUser, Db, decrypt, encrypt, newToken, parse, sha256, text, type Tx, uuid } from './common.js';
import { config, isProduction } from './config.js';
import type { RoleName, TokenPurpose } from './generated/prisma/enums.js';
import { learnerType } from './learners.js';
import { Notifier } from './notifications.js';
import { type Permission, permissionsFor, PRIVILEGED } from './permissions.js';
import { Settings } from './settings.js';

// ── Passwords: Argon2id with OWASP's recommended minimum cost ──

const argon2 = promisify(argon2Callback);
const derive = (password: string, nonce: Buffer): Promise<Buffer> =>
  argon2('argon2id', { message: password.normalize('NFKC'), nonce, parallelism: 1, tagLength: 32, memory: 19_456, passes: 2 });

export async function hashPassword(password: string): Promise<string> {
  const nonce = randomBytes(16);
  return `argon2id$19456$2$${nonce.toString('base64')}$${(await derive(password, nonce)).toString('base64')}`;
}
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [, , , nonce, tag] = stored.split('$');
  if (!nonce || !tag) return false;
  return timingSafeEqual(await derive(password, Buffer.from(nonce, 'base64')), Buffer.from(tag, 'base64'));
}
/** Checked when an email is unknown, so response time does not reveal which emails exist. */
const decoy = hashPassword(newToken());

const COMMON = ['password', 'learnhub', '12345678', 'qwerty', 'kigali', 'rwanda', 'iloveyou', 'admin'];
export const passwordRule = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(128)
  .refine((p) => /\p{L}/u.test(p) && /[^\p{L}]/u.test(p), 'Use letters and at least one number or symbol')
  .refine((p) => !COMMON.some((c) => p.toLowerCase().startsWith(c)), 'This password is too easy to guess');

// ── Rate limiting. The counts are in the database, so every API process sees the same number. ──

export async function limit(db: Db, key: string, max: number, seconds: number): Promise<void> {
  const [row] = await db.$queryRaw<[{ count: number }]>`
    INSERT INTO "RateLimit" AS r (key, count, "resetAt") VALUES (${key}, 1, now() + make_interval(secs => ${seconds}::int))
    ON CONFLICT (key) DO UPDATE SET count = CASE WHEN r."resetAt" < now() THEN 1 ELSE r.count + 1 END, "resetAt" = CASE WHEN r."resetAt" < now() THEN excluded."resetAt" ELSE r."resetAt" END
    RETURNING count`;
  if (row.count > max) throw new HttpException('Too many attempts. Please wait a few minutes and try again.', 429);
}

// ── Guard: every route needs a signed-in user unless marked @Public() ──

const PUBLIC = 'public';
const NEED = 'need';
const BEFORE_MFA = 'beforeMfa';
export const Public = () => SetMetadata(PUBLIC, true);
/** The user must hold at least one of these. */
export const Need = (...permissions: Permission[]) => SetMetadata(NEED, permissions);
const BeforeMfa = () => SetMetadata(BEFORE_MFA, true);
const FIRST_PASSWORD = 'first-password';
/** Open while a first password is still to be replaced. */
const BeforeNewPassword = () => SetMetadata(FIRST_PASSWORD, true);
export const Me = createParamDecorator((_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<AuthedRequest>().user);

const COOKIE = isProduction ? '__Host-lh_session' : 'lh_session';
const SESSION_DAYS = 7;
const IDLE_MINUTES_PRIVILEGED = 60;

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly db: Db,
    private readonly reflector: Reflector,
    private readonly settings: Settings,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const meta = <T>(key: string) => this.reflector.getAllAndOverride<T | undefined>(key, [ctx.getHandler(), ctx.getClass()]);

    // A browser adds cookies to cross-site requests by itself, but not this header.
    const usesCookie = !req.headers.authorization;
    if (usesCookie && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers['x-learnhub'] !== '1') {
      throw new ForbiddenException('Missing request header');
    }
    if (meta<boolean>(PUBLIC)) return true;

    const token = req.headers.authorization?.replace(/^Bearer /, '') ?? req.cookies[COOKIE];
    if (!token) throw new UnauthorizedException('Please sign in');
    const session = await this.db.session.findUnique({
      where: { tokenHash: sha256(token) },
      include: { user: { include: { student: { select: { id: true } } } } },
    });
    const now = Date.now();
    if (!session || session.revokedAt || session.expiresAt.getTime() < now || session.user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Please sign in');
    }
    const { user } = session;
    const idle = now - session.lastSeenAt.getTime();
    const privileged = PRIVILEGED.includes(user.role);
    if (privileged && idle > IDLE_MINUTES_PRIVILEGED * 60_000) throw new UnauthorizedException('Your session timed out. Please sign in again.');
    if (idle > 60_000) await this.db.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date() } });

    if (!session.mfaPassed && !meta<boolean>(BEFORE_MFA)) {
      const needed = user.mfaEnabled || (privileged && (await this.settings.get('security.require_mfa')));
      if (needed) throw new ForbiddenException({ message: 'A sign-in code is required', code: user.mfaEnabled ? 'MFA_REQUIRED' : 'MFA_SETUP' });
    }

    if (user.mustChangePassword && !meta<boolean>(BEFORE_MFA) && !meta<boolean>(FIRST_PASSWORD)) {
      throw new ForbiddenException({ message: 'Choose your own password first', code: 'PASSWORD_CHANGE' });
    }

    req.user = {
      id: user.id, email: user.email, fullName: user.fullName, role: user.role, schoolId: user.schoolId, sessionId: session.id,
      permissions: permissionsFor(user.role, (await this.settings.get('roles.permissions')) as Partial<Record<RoleName, string[]>>),
      studentId: user.student?.id ?? null,
    };
    const need = meta<Permission[]>(NEED);
    if (need && !need.some((p) => req.user.permissions.has(p))) throw new ForbiddenException('Your account is not allowed to do this');
    return true;
  }
}

// ── Service ──

const email = z.email('Enter a valid email address').max(200).transform((e) => e.toLowerCase());
const code = z.string().regex(/^\d{6}$/, 'Enter the 6-digit code');

@Injectable()
export class Auth {
  constructor(
    private readonly db: Db,
    private readonly notifier: Notifier,
  ) {}

  async issueToken(tx: Tx, userId: string, purpose: TokenPurpose, hours: number): Promise<string> {
    await tx.authToken.updateMany({ where: { userId, purpose, usedAt: null }, data: { usedAt: new Date() } });
    const token = newToken();
    await tx.authToken.create({ data: { userId, purpose, tokenHash: sha256(token), expiresAt: new Date(Date.now() + hours * 3_600_000) } });
    return token;
  }

  async redeemToken(tx: Tx, token: string, purpose: TokenPurpose): Promise<string> {
    const used = await tx.authToken.updateManyAndReturn({
      where: { tokenHash: sha256(token), purpose, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    if (!used[0]) throw new NotFoundException('This link has expired or was already used');
    return used[0].userId;
  }

  async startSession(tx: Tx, userId: string, req: FastifyRequest, mfaPassed = false): Promise<string> {
    const token = newToken();
    await tx.session.create({
      data: {
        userId, tokenHash: sha256(token), mfaPassed, ip: req.ip, userAgent: req.headers['user-agent']?.slice(0, 300) ?? null,
        expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000),
      },
    });
    return token;
  }

  /** Creates a staff account with no usable password and emails a link to choose one. */
  async invite(tx: Tx, data: { email: string; fullName: string; phone?: string | undefined; role: RoleName; schoolId: string | null }) {
    const exists = await tx.user.findUnique({ where: { email: data.email } });
    if (exists) throw new ConflictException('An account with this email already exists');
    const user = await tx.user.create({
      data: { ...data, phone: data.phone ?? null, status: 'ACTIVE', passwordHash: await hashPassword(newToken()) },
    });
    const token = await this.issueToken(tx, user.id, 'RESET_PASSWORD', 72);
    await this.notifier.send(tx, user.id, 'account.invited', { name: user.fullName, link: `${config.WEB_ORIGIN}/reset?token=${token}` }, `invite:${user.id}`);
    return user;
  }
}

function setCookie(res: FastifyReply, token: string): void {
  res.setCookie(COOKIE, token, { httpOnly: true, secure: isProduction, sameSite: 'lax', path: '/', maxAge: SESSION_DAYS * 86_400 });
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly db: Db,
    private readonly auth: Auth,
    private readonly notifier: Notifier,
    private readonly settings: Settings,
  ) {}

  @Public() @Post('register') @HttpCode(202)
  async register(@Body() body: unknown, @Req() req: FastifyRequest) {
    await limit(this.db, `register:${req.ip}`, 20, 3600);
    const input = parse(z.object({ email, fullName: text(120), phone: text(20).optional(), password: passwordRule, learnerType: learnerType.optional() }), body);
    const passwordHash = await hashPassword(input.password);
    await this.db.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({ where: { email: input.email } });
      // The reply is the same either way, so this form cannot be used to look up who has an account.
      if (existing && existing.status !== 'PENDING_EMAIL') {
        await this.notifier.send(tx, existing.id, 'account.exists', { name: existing.fullName, link: `${config.WEB_ORIGIN}/login` }, `exists:${existing.id}:${Math.floor(Date.now() / 3_600_000)}`);
        return;
      }
      const data = { fullName: input.fullName, phone: input.phone ?? null, passwordHash };
      const user = existing
        ? await tx.user.update({ where: { id: existing.id }, data })
        : await tx.user.create({ data: { ...data, email: input.email, role: 'STUDENT', application: { create: { learnerType: input.learnerType ?? null } } } });
      const token = await this.auth.issueToken(tx, user.id, 'VERIFY_EMAIL', 24);
      await this.notifier.send(tx, user.id, 'account.verify', { name: user.fullName, link: `${config.WEB_ORIGIN}/verify?token=${token}` }, `verify:${sha256(token)}`);
    });
    return { message: 'Check your email for a link to confirm your address.' };
  }

  @Public() @Post('verify') @HttpCode(200)
  async verify(@Body() body: unknown, @Req() req: FastifyRequest) {
    await limit(this.db, `verify:${req.ip}`, 30, 3600);
    const { token } = parse(z.object({ token: text(100) }), body);
    await this.db.$transaction(async (tx) => {
      const userId = await this.auth.redeemToken(tx, token, 'VERIFY_EMAIL');
      await tx.user.updateMany({ where: { id: userId, status: 'PENDING_EMAIL' }, data: { status: 'ACTIVE' } });
    });
    return { message: 'Your email is confirmed. You can sign in now.' };
  }

  @Public() @Post('login') @HttpCode(200)
  async login(@Body() body: unknown, @Req() req: FastifyRequest, @Res({ passthrough: true }) res: FastifyReply) {
    const input = parse(z.object({ email, password: z.string().min(1, 'Required').max(128), client: z.enum(['web', 'mobile']).default('web') }), body);
    // Many students can share one school or mobile network address, so the per-address limit is generous
    // and the per-account lock does the fine work.
    await limit(this.db, `login:${req.ip}`, config.APP_ENV === 'test' ? 5000 : 1000, 900);
    const user = await this.db.user.findUnique({ where: { email: input.email } });
    const ok = await verifyPassword(input.password, user?.passwordHash ?? (await decoy));
    const refuse = () => new UnauthorizedException('Email or password is incorrect');
    if (!user) throw refuse();
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new HttpException('Too many attempts. Please wait 15 minutes and try again.', 429);
    }
    if (!ok) {
      const { failedLogins } = await this.db.user.update({ where: { id: user.id }, data: { failedLogins: { increment: 1 } } });
      if (failedLogins >= 8) {
        await this.db.$transaction(async (tx) => {
          await tx.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: new Date(Date.now() + 15 * 60_000) } });
          await audit(tx, null, 'auth.locked', 'User', user.id, {}, req.ip);
        });
      }
      throw refuse();
    }
    if (user.status === 'PENDING_EMAIL') throw new ForbiddenException('Please confirm your email first, using the link we sent you');
    if (user.status !== 'ACTIVE') throw new ForbiddenException('This account is not active. Please contact LearnHub.');
    const token = await this.db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } });
      if (user.role !== 'STUDENT') await audit(tx, user, 'auth.login', 'User', user.id, {}, req.ip);
      return this.auth.startSession(tx, user.id, req);
    });
    if (input.client === 'web') setCookie(res, token);
    return { mfa: user.mfaEnabled, ...(input.client === 'mobile' ? { token } : {}) };
  }

  @BeforeMfa() @Get('me')
  async me(@Me() me: CurrentUser) {
    const user = await this.db.user.findUniqueOrThrow({
      where: { id: me.id },
      select: {
        id: true, email: true, fullName: true, phone: true, role: true, mfaEnabled: true, mustChangePassword: true,
        school: { select: { id: true, name: true, kind: true } },
        student: { select: { id: true, status: true, registrationNumber: true, school: { select: { id: true, name: true, kind: true } } } },
        application: { select: { id: true, status: true } }, photoKey: true, _count: { select: { sharedDocs: { where: { document: { archived: false } } } } },
      },
    });
    const { photoKey, _count, ...rest } = user;
    const agreement = await currentAgreement(this.db, me);
    const session = await this.db.session.findUniqueOrThrow({ where: { id: me.sessionId }, select: { mfaPassed: true } });
    // Tells the app which step comes next: a sign-in code is needed before anything else.
    const mfaNeeded = !session.mfaPassed && (user.mfaEnabled || (PRIVILEGED.includes(user.role) && (await this.settings.get('security.require_mfa'))));
    return { ...rest, mfaNeeded, hasPhoto: photoKey !== null, sharedDocuments: _count.sharedDocs, agreementDue: agreement !== null && !agreement.signature, school: user.school ?? user.student?.school ?? null, mfaPassed: session.mfaPassed, permissions: [...me.permissions] };
  }

  @BeforeMfa() @Post('logout') @HttpCode(204)
  async logout(@Me() me: CurrentUser, @Res({ passthrough: true }) res: FastifyReply) {
    await this.db.session.update({ where: { id: me.sessionId }, data: { revokedAt: new Date() } });
    res.clearCookie(COOKIE, { path: '/' });
  }

  @Get('sessions')
  async sessions(@Me() me: CurrentUser) {
    const rows = await this.db.session.findMany({
      where: { userId: me.id, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, userAgent: true, ip: true, createdAt: true, lastSeenAt: true },
      orderBy: { lastSeenAt: 'desc' },
    });
    return rows.map((r) => ({ ...r, current: r.id === me.sessionId }));
  }

  @Delete('sessions/:id') @HttpCode(204)
  async endSession(@Me() me: CurrentUser, @Param('id') id: string) {
    await this.db.session.updateMany({ where: { id: parse(uuid, id), userId: me.id }, data: { revokedAt: new Date() } });
  }

  // ── Authenticator app codes ──

  @BeforeMfa() @Post('mfa/setup') @HttpCode(200)
  async mfaSetup(@Me() me: CurrentUser) {
    const user = await this.db.user.findUniqueOrThrow({ where: { id: me.id } });
    if (user.mfaEnabled) throw new ConflictException('Sign-in codes are already on');
    const secret = new Secret({ size: 20 });
    await this.db.user.update({ where: { id: me.id }, data: { mfaSecret: encrypt(secret.base32) } });
    return { secret: secret.base32, uri: new TOTP({ issuer: 'LearnHub', label: me.email, secret }).toString() };
  }

  @BeforeMfa() @Post('mfa/verify') @HttpCode(200)
  async mfaVerify(@Me() me: CurrentUser, @Body() body: unknown, @Req() req: FastifyRequest) {
    await limit(this.db, `mfa:${me.id}`, 10, 900);
    const input = parse(z.object({ code }), body);
    const user = await this.db.user.findUniqueOrThrow({ where: { id: me.id } });
    if (!user.mfaSecret) throw new ConflictException('Set up your authenticator app first');
    const delta = new TOTP({ secret: Secret.fromBase32(decrypt(user.mfaSecret)) }).validate({ token: input.code, window: 1 });
    const step = Math.floor(Date.now() / 30_000) + (delta ?? 0);
    const wrong = () => new UnauthorizedException('That code is not correct');
    if (delta === null) throw wrong();
    await this.db.$transaction(async (tx) => {
      // The condition makes each code work once, even if two requests arrive together.
      const { count } = await tx.user.updateMany({
        where: { id: me.id, OR: [{ mfaLastStep: null }, { mfaLastStep: { lt: step } }] },
        data: { mfaLastStep: step, mfaEnabled: true },
      });
      if (count === 0) throw wrong();
      await tx.session.update({ where: { id: me.sessionId }, data: { mfaPassed: true } });
      if (!user.mfaEnabled) await audit(tx, me, 'auth.mfa_enabled', 'User', me.id, {}, req.ip);
    });
    return { message: 'Signed in' };
  }

  // ── Password ──

  @Public() @Post('forgot') @HttpCode(202)
  async forgot(@Body() body: unknown, @Req() req: FastifyRequest) {
    await limit(this.db, `forgot:${req.ip}`, 10, 3600);
    const input = parse(z.object({ email }), body);
    const user = await this.db.user.findUnique({ where: { email: input.email } });
    if (user?.status === 'ACTIVE') {
      await this.db.$transaction(async (tx) => {
        const token = await this.auth.issueToken(tx, user.id, 'RESET_PASSWORD', 1);
        await this.notifier.send(tx, user.id, 'account.reset', { name: user.fullName, link: `${config.WEB_ORIGIN}/reset?token=${token}` }, `reset:${sha256(token)}`);
      });
    }
    return { message: 'If that address has an account, a link is on its way.' };
  }

  @Public() @Post('reset') @HttpCode(200)
  async reset(@Body() body: unknown, @Req() req: FastifyRequest) {
    await limit(this.db, `reset:${req.ip}`, 20, 3600);
    const input = parse(z.object({ token: text(100), password: passwordRule }), body);
    const passwordHash = await hashPassword(input.password);
    await this.db.$transaction(async (tx) => {
      const userId = await this.auth.redeemToken(tx, input.token, 'RESET_PASSWORD');
      await tx.user.update({ where: { id: userId }, data: { passwordHash, failedLogins: 0, lockedUntil: null, mustChangePassword: false } });
      await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await audit(tx, null, 'auth.password_reset', 'User', userId, {}, req.ip);
    });
    return { message: 'Your password is changed. Please sign in.' };
  }

  @BeforeNewPassword() @Post('password') @HttpCode(200)
  async changePassword(@Me() me: CurrentUser, @Body() body: unknown, @Req() req: FastifyRequest) {
    await limit(this.db, `password:${me.id}`, 10, 900);
    const input = parse(z.object({ current: z.string().max(128), password: passwordRule }), body);
    const user = await this.db.user.findUniqueOrThrow({ where: { id: me.id } });
    if (!(await verifyPassword(input.current, user.passwordHash))) throw new ForbiddenException('Your current password is not correct');
    if (input.current === input.password) throw new BadRequestException('Choose a password that is different from the first one');
    const passwordHash = await hashPassword(input.password);
    await this.db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: me.id }, data: { passwordHash, mustChangePassword: false } });
      await tx.session.updateMany({ where: { userId: me.id, revokedAt: null, id: { not: me.sessionId } }, data: { revokedAt: new Date() } });
      await audit(tx, me, 'auth.password_changed', 'User', me.id, {}, req.ip);
    });
    return { message: 'Your password is changed' };
  }

  // ── Demo only ──

  /** Signs in as a seeded demo account. Returns 404 outside the demo and development environments. */
  @Public() @Post('demo') @HttpCode(200)
  async demo(@Body() body: unknown, @Req() req: FastifyRequest, @Res({ passthrough: true }) res: FastifyReply) {
    if (config.APP_ENV !== 'development' && config.APP_ENV !== 'demo') throw new NotFoundException();
    const input = parse(z.object({ role: z.enum(['MAIN_ADMIN', 'HEAD_OF_SCHOOL', 'ACCOUNTANT', 'STUDENT_AFFAIRS', 'TEACHER', 'STUDENT']) }), body);
    const name = { MAIN_ADMIN: 'admin', HEAD_OF_SCHOOL: 'head', ACCOUNTANT: 'accountant', STUDENT_AFFAIRS: 'affairs', TEACHER: 'teacher', STUDENT: 'student' }[input.role];
    const user = await this.db.user.findFirst({ where: { email: `${name}@demo.learnhub.test`, role: input.role, status: 'ACTIVE' } });
    if (!user) throw new NotFoundException('Load the demo data first');
    setCookie(res, await this.auth.startSession(this.db, user.id, req, true));
    return { role: user.role };
  }
}
