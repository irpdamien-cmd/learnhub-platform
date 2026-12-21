import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { Secret, TOTP } from 'otpauth';
import pg from 'pg';

// Each run creates its own database and removes it afterwards. The development one is never touched.
const root = resolve(import.meta.dirname, '../../..');
process.loadEnvFile(resolve(root, '.env'));
const url = new URL(process.env.DATABASE_URL!);
const maintenance = url.href;
const database = `learnhub_test_${Date.now()}`;
url.pathname = `/${database}`;
Object.assign(process.env, { APP_ENV: 'test', DATABASE_URL: url.href, STORAGE_DIR: '.data/files-test', MAIL_DRIVER: 'capture', MAIL_DIR: '.data/mail-test', RUN_WORKER: 'false' });

const { createApp } = await import('../dist/app.js');
const { Db } = await import('../dist/common.js');
const { loadCatalogue, FEES } = await import('../dist/catalogue-data.js');
const { hashPassword } = await import('../dist/auth.js');

export const PASSWORD = `Test-${randomBytes(8).toString('hex')}`;

async function sql(statement: string): Promise<void> {
  const client = new pg.Client({ connectionString: maintenance });
  await client.connect();
  await client.query(statement).finally(() => client.end());
}

export async function setup(): Promise<void> {
  await sql(`CREATE DATABASE ${database}`);
  execFileSync(process.execPath, [resolve(root, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy'], { cwd: resolve(import.meta.dirname, '..'), env: process.env, stdio: 'pipe' });
}
export const teardown = () => sql(`DROP DATABASE ${database}`);

export async function start() {
  const app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  const db = app.get(Db);
  return { app, db };
}

export type Reply = { status: number; body: any; raw: Buffer; headers: Record<string, unknown> };
type Api = Awaited<ReturnType<typeof start>>['app'];

export class Client {
  token = '';
  private readonly app: Api;
  constructor(app: Api) {
    this.app = app;
  }

  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply> {
    const res = await this.app.inject({
      method: method as 'GET', url: `/api${path}`,
      headers: { ...(this.token ? { authorization: `Bearer ${this.token}` } : { 'x-learnhub': '1' }), ...headers },
      ...(body === undefined ? {} : { payload: body as object }),
    });
    const text = res.payload;
    let parsed: unknown = text;
    try { parsed = JSON.parse(text); } catch { /* files */ }
    return { status: res.statusCode, body: parsed, raw: res.rawPayload, headers: res.headers };
  }
  get = (path: string) => this.call('GET', path);
  post = (path: string, body: unknown = {}) => this.call('POST', path, body);
  put = (path: string, body: unknown = {}) => this.call('PUT', path, body);
  patch = (path: string, body: unknown = {}) => this.call('PATCH', path, body);
  del = (path: string) => this.call('DELETE', path);

  async upload(path: string, file: Buffer, name: string, fields: Record<string, string> = {}): Promise<Reply> {
    const boundary = randomUUID();
    const parts = Object.entries(fields).map(([k, v]) => Buffer.from(`--${boundary}\r\ncontent-disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
    const payload = Buffer.concat([...parts, Buffer.from(`--${boundary}\r\ncontent-disposition: form-data; name="file"; filename="${name}"\r\ncontent-type: application/octet-stream\r\n\r\n`), file, Buffer.from(`\r\n--${boundary}--\r\n`)]);
    return this.call('POST', path, payload, { 'content-type': `multipart/form-data; boundary=${boundary}` });
  }

  async login(email: string, password = PASSWORD): Promise<this> {
    const res = await this.post('/auth/login', { email, password, client: 'mobile' });
    if (res.status !== 200) throw new Error(`Login failed for ${email}: ${JSON.stringify(res.body)}`);
    this.token = res.body.token;
    return this;
  }
  /** Sets up an authenticator and passes the second step. */
  async mfa(): Promise<this> {
    const { body } = await this.post('/auth/mfa/setup');
    const code = new TOTP({ secret: Secret.fromBase32(body.secret) }).generate();
    const res = await this.post('/auth/mfa/verify', { code });
    if (res.status !== 200) throw new Error('Second step failed');
    return this;
  }
}

export const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

/** Two schools with staff, a school year, and the catalogue. */
export async function world(app: Api, db: InstanceType<typeof Db>) {
  await loadCatalogue(db);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kigali' }).format(new Date());
  const plus = (n: number) => new Date(Date.parse(today) + n * 86_400_000);
  const year = await db.academicYear.create({
    data: { name: 'Test year', current: true, startsOn: plus(-10), endsOn: plus(200), fees: { create: FEES.map((f) => ({ ...f })) }, terms: { create: [{ number: 1, startsOn: plus(-10), endsOn: plus(90) }, { number: 2, startsOn: plus(100), endsOn: plus(200) }] } },
    include: { terms: { orderBy: { number: 'asc' } } },
  });
  const own = await db.school.findUniqueOrThrow({ where: { code: 'LEARNHUB' } });
  const partner = await db.school.create({ data: { code: 'PART', name: 'Partner', kind: 'PARTNER' } });
  const passwordHash = await hashPassword(PASSWORD);
  const make = (email: string, role: any, schoolId: string | null) => db.user.create({ data: { email: `${email}@example.test`, fullName: email, role, schoolId, status: 'ACTIVE', passwordHash } });
  const users = {
    admin: await make('admin', 'MAIN_ADMIN', null), head: await make('head', 'HEAD_OF_SCHOOL', own.id), accountant: await make('accountant', 'ACCOUNTANT', null), accountant2: await make('accountant2', 'ACCOUNTANT', null),
    affairs: await make('affairs', 'STUDENT_AFFAIRS', own.id), teacher: await make('teacher', 'TEACHER', own.id), teacher2: await make('teacher2', 'TEACHER', own.id),
    pHead: await make('phead', 'HEAD_OF_SCHOOL', partner.id), pAffairs: await make('paffairs', 'STUDENT_AFFAIRS', partner.id), pTeacher: await make('pteacher', 'TEACHER', partner.id),
  };
  const as = {} as Record<keyof typeof users, Client>;
  for (const key of Object.keys(users) as (keyof typeof users)[]) {
    as[key] = await new Client(app).login(users[key].email);
    if (!key.toLowerCase().includes('teacher')) await as[key].mfa();
  }
  const mcb = await db.combination.findUniqueOrThrow({ where: { code: 'MCB' } });
  const subjects = Object.fromEntries((await db.subject.findMany()).map((s) => [s.code, s.id]));
  return { year, term: year.terms[0]!, term2: year.terms[1]!, own, partner, users, as, mcb, subjects, today, plus, passwordHash };
}
