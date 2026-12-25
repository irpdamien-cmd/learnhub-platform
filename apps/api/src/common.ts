import { BadRequestException, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import type { FastifyRequest } from 'fastify';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { config } from './config.js';
import { Prisma, PrismaClient } from './generated/prisma/client.js';
import type { RoleName } from './generated/prisma/enums.js';
import type { Permission } from './permissions.js';

@Injectable()
export class Db extends PrismaClient implements OnModuleDestroy {
  constructor() {
    super({ adapter: new PrismaPg({ connectionString: config.DATABASE_URL, max: config.API_PROCESSES > 1 ? 10 : 20 }), transactionOptions: { maxWait: 10_000, timeout: 20_000 } }); // the usual 2 and 5 seconds refuse work on a busy computer
  }
  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}

export type Tx = Prisma.TransactionClient;

export interface CurrentUser {
  id: string;
  email: string;
  fullName: string;
  role: RoleName;
  /** Null means the whole platform. */
  schoolId: string | null;
  sessionId: string;
  permissions: Set<Permission>;
  studentId: string | null;
}

export type AuthedRequest = FastifyRequest & { user: CurrentUser };

/** Limits a query to the user's own school. */
export function inSchool(user: CurrentUser): { schoolId?: string } {
  return user.schoolId ? { schoolId: user.schoolId } : {};
}

export function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input ?? {});
  if (!result.success) {
    throw new BadRequestException({
      message: 'Please check the highlighted fields',
      fields: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  return result.data;
}

export const uuid = z.uuid();
export const isoDate = z.iso.date();
export const text = (max = 200) => z.string().trim().min(1, 'Required').max(max);

// ── Dates. Rwanda is UTC+2 all year, with no daylight saving. ──

const KIGALI_OFFSET = '+02:00';
const kigaliDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kigali' });
export function kigaliToday(now = new Date()): string {
  return kigaliDate.format(now);
}
export function kigaliTime(date: string, minutes: number): Date {
  const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
  const mm = String(minutes % 60).padStart(2, '0');
  return new Date(`${date}T${hh}:${mm}:00${KIGALI_OFFSET}`);
}
export function formatKigali(date: Date, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kigali', ...options }).format(date);
}
export const day = (d: Date): string => d.toISOString().slice(0, 10);
export const addDays = (date: string, days: number): string => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return day(d);
};

// ── Crypto ──

const secret = Buffer.from(config.APP_SECRET, 'hex');
const subkey = (purpose: string) => createHmac('sha256', secret).update(purpose).digest();
const encryptionKey = subkey('encryption');
const linkKey = subkey('media-links');

export const newToken = (): string => randomBytes(32).toString('base64url');
export const sha256 = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex');

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey, iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}
export function decrypt(sealed: string): string {
  const raw = Buffer.from(sealed, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey, raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}

/** Signature for a short-lived media link. */
export function signLink(subject: string, expires: number): string {
  return createHmac('sha256', linkKey).update(`${subject}|${expires}`).digest('base64url');
}
export function checkLink(subject: string, expires: number, signature: string): boolean {
  if (!Number.isFinite(expires) || expires < Date.now() / 1000) return false;
  const want = Buffer.from(signLink(subject, expires));
  const got = Buffer.from(signature);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** The subjects a student takes: the chosen ones, or every subject of the course. */
export function takes(student: { subjectIds: string[] }): { subjectId?: { in: string[] } } {
  return student.subjectIds.length ? { subjectId: { in: student.subjectIds } } : {};
}

// ── Audit ──

export async function audit(
  tx: Tx,
  actor: Pick<CurrentUser, 'id' | 'schoolId'> | null,
  action: string,
  entity: string,
  entityId: string | null,
  detail: Prisma.InputJsonObject = {},
  ip?: string,
): Promise<void> {
  await tx.auditLog.create({
    data: { actorId: actor?.id ?? null, schoolId: actor?.schoolId ?? null, action, entity, entityId, detail, ip: ip ?? null },
  });
}

/** Next value of a named counter. The row lock makes it gap-free within committed work. */
export async function nextNumber(tx: Tx, name: string): Promise<number> {
  const row = await tx.counter.upsert({
    where: { name },
    create: { name, value: 1 },
    update: { value: { increment: 1 } },
  });
  return row.value;
}
