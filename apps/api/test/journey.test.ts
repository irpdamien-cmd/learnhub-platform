import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { Client, PASSWORD, PDF, setup, start, teardown, world } from './helpers.ts';

let app: Awaited<ReturnType<typeof start>>['app'];
let db: Awaited<ReturnType<typeof start>>['db'];
let w: Awaited<ReturnType<typeof world>>;
const ok = (r: { status: number; body: unknown }, status = 200) => assert.equal(r.status, status, JSON.stringify(r.body));
const linkToken = (body: string) => /token=([\w-]+)/.exec(body)![1]!;

before(async () => {
  await setup();
  ({ app, db } = await start());
  w = await world(app, db);
});
after(async () => {
  await app?.close();
  await teardown();
});

const details = (n: number) => ({
  personal: { fullName: `Applicant ${n}`, birthDate: '2001-02-03', gender: 'FEMALE', nationality: 'Rwandan', idType: 'NATIONAL_ID', idNumber: String(1200180000000000 + n), phone: '+250780000000', province: 'Kigali', district: 'Kicukiro', sector: 'Test', cell: 'Test' },
  guardian: { fullName: 'Parent', relationship: 'Mother', phone: '+250780000001', address: 'Kigali' },
  academic: { previousSchool: 'A school', highestLevel: 'O_LEVEL', oLevelYear: 2018, examYear: 2027 },
});

/** Register, confirm email, apply, be approved. */
async function approved(n: number, school = w.own.id, officer = w.as.affairs): Promise<{ me: Client; studentId: string; userId: string }> {
  const email = `new${n}@example.test`;
  const me = new Client(app);
  ok(await me.post('/auth/register', { email, fullName: `Applicant ${n}`, password: PASSWORD }), 202);
  const user = await db.user.findUniqueOrThrow({ where: { email } });
  const mail = await db.notification.findFirstOrThrow({ where: { userId: user.id, template: 'account.verify' } });
  ok(await me.post('/auth/verify', { token: linkToken(mail.body) }));
  await me.login(email);
  ok(await me.patch('/application', { schoolId: school, combinationId: w.mcb.id, programme: 'ONLINE', learnerType: 'PRIVATE_CANDIDATE', ...details(n) }));
  for (const type of ['NATIONAL_ID', 'O_LEVEL_RESULT']) ok(await me.upload(`/application/documents?type=${type}`, PDF, 'scan.pdf'), 201);
  ok(await me.upload('/application/documents?type=PASSPORT_PHOTO', Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(50)]), 'photo.png'), 201);
  ok(await me.post('/application/submit'));
  const application = await db.application.findUniqueOrThrow({ where: { userId: user.id }, include: { documents: true } });
  for (const d of application.documents) ok(await officer.post(`/applications/documents/${d.id}/review`, { status: 'ACCEPTED' }));
  ok(await officer.post(`/applications/${application.id}/decide`, { decision: 'APPROVE' }));
  const student = await db.student.findUniqueOrThrow({ where: { userId: user.id } });
  return { me, studentId: student.id, userId: user.id };
}

async function pay(s: { me: Client }, amount: number, reference: string): Promise<string> {
  const r = await s.me.upload('/finance/claims', PDF, 'proof.pdf', { amount: String(amount), channel: 'MOMO', reference, paidAt: w.today });
  ok(r, 201);
  return r.body.id;
}
async function enrolled(n: number, classId: string | null, school = w.own.id, officer = w.as.affairs) {
  const s = await approved(n, school, officer);
  ok(await w.as.accountant.post(`/finance/claims/${await pay(s, 20_000, `ENROL${n}`)}/verify`, { checkedAgainstRecords: true }));
  if (classId) ok(await officer.patch(`/students/${s.studentId}`, { classId }));
  return s;
}

describe('sign-in and access', () => {
  test('every route refuses visitors unless it is public', async () => {
    const visitor = new Client(app);
    for (const path of ['/auth/me', '/applications', '/finance/overview', '/students', '/admin/users', '/library', '/my/assessments', '/reports', '/dashboard', '/system/status', '/catalogue', '/schedule', '/classes']) {
      ok(await visitor.get(path), 401);
    }
    ok(await visitor.get('/public/site'));
    ok(await visitor.get('/system/health'));
  });

  test('privileged staff need a sign-in code before anything else', async () => {
    const c = await new Client(app).login('affairs@example.test');
    const r = await c.get('/applications');
    ok(r, 403);
    assert.equal(r.body.code, 'MFA_REQUIRED');
  });

  test('browser requests without the LearnHub header are refused', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'a@b.rw', password: 'x' } });
    assert.equal(r.statusCode, 403);
  });

  test('the demo sign-in does not exist outside the demo', async () => {
    ok(await new Client(app).post('/auth/demo', { role: 'MAIN_ADMIN' }), 404);
  });

  test('an account locks after eight wrong passwords', async () => {
    await db.user.create({ data: { email: 'locked@example.test', fullName: 'L', role: 'STUDENT', status: 'ACTIVE', passwordHash: w.passwordHash } });
    const c = new Client(app);
    for (let i = 0; i < 8; i++) ok(await c.post('/auth/login', { email: 'locked@example.test', password: 'wrong' }), 401);
    ok(await c.post('/auth/login', { email: 'locked@example.test', password: PASSWORD }), 429);
  });

  test('registration does not reveal that an email already exists', async () => {
    const a = await new Client(app).post('/auth/register', { email: 'head@example.test', fullName: 'X', password: PASSWORD });
    const b = await new Client(app).post('/auth/register', { email: 'fresh@example.test', fullName: 'X', password: PASSWORD });
    assert.deepEqual([a.status, a.body], [b.status, b.body]);
  });

  test('a password reset link works once and ends other sessions', async () => {
    const user = await db.user.create({ data: { email: 'forgetful@example.test', fullName: 'F', role: 'STUDENT', status: 'ACTIVE', passwordHash: w.passwordHash } });
    const old = await new Client(app).login(user.email);
    ok(await new Client(app).post('/auth/forgot', { email: user.email }), 202);
    const mail = await db.notification.findFirstOrThrow({ where: { userId: user.id, template: 'account.reset' } });
    const body = { token: linkToken(mail.body), password: `New-${PASSWORD}` };
    ok(await new Client(app).post('/auth/reset', body));
    ok(await new Client(app).post('/auth/reset', body), 404);
    ok(await old.get('/auth/me'), 401);
    await new Client(app).login(user.email, body.password);
    const list = await old.get('/notifications');
    ok(list, 401);
  });

  test('each role is refused work that belongs to others', async () => {
    const refused: [keyof typeof w.as, string, string][] = [
      ['teacher', 'GET', '/applications'], ['teacher', 'GET', '/finance/overview'], ['teacher', 'GET', '/admin/users'], ['affairs', 'GET', '/finance/claims'], ['affairs', 'GET', '/admin/audit'],
      ['accountant', 'GET', '/applications'], ['accountant', 'PUT', '/finance/fees'], ['head', 'PUT', '/admin/settings/assessment.pass_mark'], ['head', 'POST', '/admin/users'], ['head', 'GET', '/system/status'], ['admin', 'GET', '/library'],
    ];
    for (const [who, method, path] of refused) assert.equal((await w.as[who].call(method, path, method === 'GET' ? undefined : {})).status, 403, `${who} ${method} ${path}`);
  });

  test('settings cannot hand a reserved power to another role', async () => {
    ok(await w.as.admin.put('/admin/settings/roles.permissions', { value: { ACCOUNTANT: ['finance.adjust'] } }), 400);
    ok(await w.as.admin.put('/admin/settings/roles.permissions', { value: { STUDENT: ['finance.view'] } }), 400);
  });
});

describe('admission and payment', () => {
  test('from application to registration number', async () => {
    const s = await approved(1);
    const account = await s.me.get('/finance/mine');
    ok(account);
    assert.equal(account.body.summary.totalFees, 110_000);
    assert.equal(account.body.initial.amount, 11_000);
    assert.equal(account.body.student.registrationNumber, null);
    ok(await s.me.get('/library'), 403);

    const first = await pay(s, 5_000, 'PAY-A');
    assert.equal((await s.me.get('/finance/mine')).body.summary.paid, 0, 'a claim alone changes nothing');
    ok(await w.as.accountant.post(`/finance/claims/${first}/verify`, {}), 400);
    const r1 = await w.as.accountant.post(`/finance/claims/${first}/verify`, { checkedAgainstRecords: true });
    ok(r1);
    assert.equal(r1.body.registrationNumber, null, '5 000 is below the first payment');
    const r2 = await w.as.accountant.post(`/finance/claims/${await pay(s, 6_000, 'PAY-B')}/verify`, { checkedAgainstRecords: true });
    assert.match(r2.body.registrationNumber, /^LH\/\d{4}\/\d{4}$/);
    ok(await s.me.get('/library'));
    ok(await w.as.accountant.post(`/finance/claims/${first}/verify`, { checkedAgainstRecords: true }), 409);

    const entry = (await s.me.get('/finance/mine')).body.entries.find((e: any) => e.receipt);
    const receipt = await s.me.get(`/finance/receipts/${entry.receipt.id}`);
    ok(receipt);
    assert.equal(receipt.raw.subarray(0, 5).toString(), '%PDF-');
  });

  test('the same payment reference cannot be claimed twice', async () => {
    const s = await approved(2);
    await pay(s, 1000, 'SAME1');
    ok(await s.me.upload('/finance/claims', PDF, 'p.pdf', { amount: '1000', channel: 'MOMO', reference: 'same1', paidAt: w.today }), 409);
  });

  test('two accountants verifying together count the payment once', async () => {
    const s = await approved(3);
    const id = await pay(s, 12_000, 'RACE1');
    const results = await Promise.all([w.as.accountant, w.as.accountant2, w.as.accountant, w.as.accountant2].map((c) => c.post(`/finance/claims/${id}/verify`, { checkedAgainstRecords: true })));
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409, 409]);
    assert.equal((await s.me.get('/finance/mine')).body.summary.paid, 12_000);
  });

  test('registration numbers are unique when many are issued together', async () => {
    const list = [];
    for (let n = 10; n < 16; n++) list.push(await approved(n));
    const claims = await Promise.all(list.map((s, i) => pay(s, 11_000, `MANY${i}`)));
    const numbers = (await Promise.all(claims.map((id) => w.as.accountant.post(`/finance/claims/${id}/verify`, { checkedAgainstRecords: true })))).map((r) => r.body.registrationNumber);
    assert.equal(new Set(numbers).size, 6, JSON.stringify(numbers));
    assert.ok(numbers.every(Boolean));
  });

  test('whoever records cash cannot verify it', async () => {
    const s = await approved(4);
    const r = await w.as.accountant.post(`/finance/students/${s.studentId}/payments`, { amount: 11_000, channel: 'CASH', reference: 'CASH-0001', paidAt: w.today });
    ok(r, 201);
    ok(await w.as.accountant.post(`/finance/claims/${r.body.id}/verify`, { checkedAgainstRecords: true }), 403);
    ok(await w.as.accountant2.post(`/finance/claims/${r.body.id}/verify`, { checkedAgainstRecords: true }));
  });

  test('a correction needs the Main Administrator, and history stays', async () => {
    const s = await enrolled(5, null);
    const entry = await db.ledgerEntry.findFirstOrThrow({ where: { studentId: s.studentId, kind: 'PAYMENT' } });
    const r = await w.as.accountant.post('/finance/adjustments', { kind: 'REVERSAL', targetEntryId: entry.id, reason: 'Wrong student' });
    ok(r, 201);
    ok(await w.as.accountant.post(`/finance/adjustments/${r.body.id}/decide`, { approve: true }), 403);
    ok(await w.as.admin.post(`/finance/adjustments/${r.body.id}/decide`, { approve: true }));
    assert.equal((await s.me.get('/finance/mine')).body.summary.paid, 0);
    await assert.rejects(db.ledgerEntry.delete({ where: { id: entry.id } }), /append-only/);
    await assert.rejects(db.ledgerEntry.update({ where: { id: entry.id }, data: { amount: 1 } }), /append-only/);
    await assert.rejects(db.auditLog.deleteMany({}), /append-only/);
  });

  test('a registration number changes only through the recorded correction', async () => {
    const s = await enrolled(6, null);
    await assert.rejects(db.student.update({ where: { id: s.studentId }, data: { registrationNumber: 'X' } }), /fixed once issued/);
    ok(await w.as.affairs.post(`/students/${s.studentId}/registration-number`, { registrationNumber: 'LH/2026/9999', reason: 'x' }), 403);
    ok(await w.as.admin.post(`/students/${s.studentId}/registration-number`, { registrationNumber: 'LH/2026/9999', reason: 'Typing error' }));
  });

  test('a partner school student is billed 50 000 and stays private to that school', async () => {
    const s = await enrolled(7, null, w.partner.id, w.as.pAffairs);
    assert.equal((await s.me.get('/finance/mine')).body.summary.totalFees, 50_000);
    const application = await db.application.findUniqueOrThrow({ where: { userId: s.userId }, include: { documents: true } });
    ok(await w.as.affairs.get(`/applications/${application.id}`), 404);
    ok(await w.as.affairs.get(`/applications/documents/${application.documents[0]!.id}`), 404);
    ok(await w.as.affairs.patch(`/students/${s.studentId}`, { status: 'SUSPENDED' }), 404);
    const list = await w.as.head.get('/students');
    assert.ok(!list.body.some((x: any) => x.id === s.studentId));
  });

  test('a course outside the NESA list is open, but the notice must be accepted', async () => {
    const bcg = await db.combination.findUniqueOrThrow({ where: { code: 'BCG' } });
    await db.user.create({ data: { email: 'bcg@example.test', fullName: 'B', role: 'STUDENT', status: 'ACTIVE', passwordHash: w.passwordHash, application: { create: { learnerType: 'PRIVATE_CANDIDATE' } } } });
    const me = await new Client(app).login('bcg@example.test');
    ok(await me.patch('/application', { schoolId: w.own.id, combinationId: bcg.id, programme: 'DAY', ...details(90) }));
    const r = await me.post('/application/submit');
    ok(r, 400);
    assert.match(r.body.message, /notice/);
    ok(await me.patch('/application', { noticeAccepted: true }));
    assert.match((await me.post('/application/submit')).body.message, /documents are missing/);
  });

  const PHOTO = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(50)]);
  /** A person who registered as this kind of student, with a course and no ID number. */
  async function newcomer(n: number, type: string, code: string, extra: object) {
    const email = `kind${n}@example.test`;
    // One registers through the form. The others are created directly, because sign-ups from one address are limited.
    if (n === 40) ok(await new Client(app).post('/auth/register', { email, fullName: `Kind ${n}`, password: PASSWORD, learnerType: type }), 202);
    else await db.user.create({ data: { email, fullName: `Kind ${n}`, role: 'STUDENT', passwordHash: w.passwordHash, application: { create: { learnerType: type as 'PRIMARY' } } } });
    const user = await db.user.update({ where: { email }, data: { status: 'ACTIVE' } });
    const me = await new Client(app).login(email);
    const course = await db.combination.findUniqueOrThrow({ where: { code } });
    const { idType: _t, idNumber: _n, ...person } = details(n).personal;
    ok(await me.patch('/application', { schoolId: w.own.id, combinationId: course.id, programme: 'ONLINE', noticeAccepted: true, personal: person, guardian: type === 'PROFESSIONAL' ? {} : details(n).guardian, ...extra }));
    ok(await me.upload('/application/documents?type=PASSPORT_PHOTO', PHOTO, 'photo.png'), 201);
    const decide = async () => {
      const application = await db.application.findUniqueOrThrow({ where: { userId: user.id }, include: { documents: true } });
      for (const d of application.documents) ok(await w.as.affairs.post(`/applications/documents/${d.id}/review`, { status: 'ACCEPTED' }));
      return w.as.affairs.post(`/applications/${application.id}/decide`, { decision: 'APPROVE' });
    };
    return { me, user, course, decide };
  }

  test('primary and secondary students need no ID or result slip, and pay their own price', async () => {
    for (const [n, type, code, academic, total] of [[40, 'PRIMARY', 'P4', { previousSchool: 'Primary school' }, 30_000], [41, 'SECONDARY', 'MCB', { previousSchool: 'Secondary school', currentClass: 'S5' }, 35_000]] as const) {
      const s = await newcomer(n, type, code, { academic });
      assert.deepEqual((await s.me.get('/application')).body.requiredDocuments, ['PASSPORT_PHOTO']);
      ok(await s.me.post('/application/submit'));
      ok(await s.decide());
      assert.equal((await s.me.get('/finance/mine')).body.summary.totalFees, total, type);
    }
  });

  test('a private candidate cannot send the application without an ID and the S3 slip', async () => {
    const s = await newcomer(42, 'PRIVATE_CANDIDATE', 'MCB', { academic: details(42).academic });
    const r = await s.me.post('/application/submit');
    ok(r, 400);
    assert.ok(r.body.fields.some((f: any) => f.path === 'personal.idNumber'), JSON.stringify(r.body));
    ok(await s.me.patch('/application', { personal: details(42).personal }));
    const second = await s.me.post('/application/submit');
    ok(second, 400);
    assert.match(second.body.message, /documents are missing/);
  });

  test('a course must fit the kind of student, and changing the answer takes the course away', async () => {
    const s = await newcomer(43, 'PRIMARY', 'P1', { academic: { previousSchool: 'x' } });
    ok(await s.me.patch('/application', { combinationId: w.mcb.id }), 400);
    ok(await s.me.patch('/application', { learnerType: 'SECONDARY' }));
    assert.equal((await s.me.get('/application')).body.combination, null);
    ok(await s.me.post('/application/submit'), 400);
  });

  test('a professional course opens once the Main Administrator has set its price', async () => {
    const s = await newcomer(44, 'PROFESSIONAL', 'AUTOCAD', { academic: {} });
    ok(await s.me.post('/application/submit'));
    const early = await s.decide();
    ok(early, 409);
    assert.match(early.body.message, /price of AutoCAD is not set/);
    const price = { yearId: w.year.id, schoolKind: 'OWN', learnerType: null, combinationId: s.course.id };
    ok(await w.as.accountant.put('/finance/fees', { ...price, code: 'COURSE', label: 'Course', amount: 150_000, frequency: 'ONCE' }), 403);
    ok(await w.as.admin.put('/finance/fees', { ...price, learnerType: 'PRIMARY', code: 'COURSE', label: 'Course', amount: 1, frequency: 'ONCE' }), 400);
    ok(await w.as.admin.put('/finance/fees', { ...price, code: 'COURSE', label: 'Course', amount: 150_000, frequency: 'ONCE' }));
    ok(await w.as.admin.put('/finance/fees', { ...price, code: 'EXAM', label: 'Exam', amount: 20_000, frequency: 'ONCE' }));
    ok(await s.decide());
    assert.equal((await s.me.get('/finance/mine')).body.summary.totalFees, 170_000);
    const exam = (await w.as.admin.get('/finance/fees')).body.find((f: any) => f.code === 'EXAM');
    ok(await w.as.admin.del(`/finance/fees/${exam.id}`), 204);
    const usual = (await w.as.admin.get('/finance/fees')).body.find((f: any) => f.learnerType === 'PRIMARY');
    ok(await w.as.admin.del(`/finance/fees/${usual.id}`), 404);
  });

  test('files are checked by content, not by name', async () => {
    const me = await new Client(app).login('bcg@example.test');
    ok(await me.upload('/application/documents?type=NATIONAL_ID', Buffer.from('<script>alert(1)</script>'), 'id.pdf'), 400);
    ok(await me.upload('/application/documents?type=NATIONAL_ID', Buffer.concat([PDF, Buffer.alloc(11 * 1048576)]), 'id.pdf'), 413);
  });

  test('a student cannot open another student\'s receipt or documents', async () => {
    const a = await enrolled(8, null);
    const b = await enrolled(9, null);
    const receipt = await db.receipt.findFirstOrThrow({ where: { entry: { studentId: a.studentId } } });
    const doc = await db.document.findFirstOrThrow({ where: { application: { userId: a.userId } } });
    ok(await b.me.get(`/finance/receipts/${receipt.id}`), 404);
    ok(await b.me.get(`/application/documents/${doc.id}`), 404);
    ok(await a.me.get(`/application/documents/${doc.id}`));
  });

  test('finance totals match the ledger, and the export blocks formulas', async () => {
    const o = (await w.as.accountant.get('/finance/overview')).body;
    const each = (await w.as.accountant.get('/finance/students')).body as any[];
    assert.equal(o.collected, each.reduce((n, s) => n + s.paid, 0));
    assert.equal(o.expected, each.reduce((n, s) => n + s.totalFees, 0));
    const csv = await w.as.accountant.get(`/finance/export.csv?from=${w.today}&to=${w.today}`);
    ok(csv);
    assert.ok(!/(^|,)"[=+@-]/m.test(csv.raw.toString()));
  });
});

describe('teaching', () => {
  let classId: string;
  let pupil: Awaited<ReturnType<typeof enrolled>>;
  let outsider: Awaited<ReturnType<typeof enrolled>>;
  let chapterId: string;

  before(async () => {
    const group = await w.as.head.post('/classes', { combinationId: w.mcb.id, name: 'MCB A', programme: 'ONLINE', capacity: 5 });
    ok(group, 201);
    classId = group.body.id;
    for (const [t, s] of [['teacher', 'MATH001'], ['teacher2', 'CHEM002']] as const) ok(await w.as.head.post(`/classes/${classId}/teachers`, { teacherId: w.users[t].id, subjectId: w.subjects[s] }), 201);
    ok(await w.as.head.post(`/classes/${classId}/teachers`, { teacherId: w.users.pTeacher.id, subjectId: w.subjects.MATH001 }), 400);
    const chapter = await w.as.admin.post(`/catalogue/subjects/${w.subjects.MATH001}/chapters`, { number: 1, title: 'Algebra' });
    ok(chapter, 201);
    chapterId = chapter.body.id;
    pupil = await enrolled(30, classId);
    outsider = await enrolled(31, null);
  });

  test('material is invisible until approved, and the old version stays until a new one is approved', async () => {
    const t = w.as.teacher;
    ok(await w.as.teacher2.post('/content', { subjectId: w.subjects.MATH001, chapterId, kind: 'NOTES', title: 'x', objective: 'x' }), 403);
    const m = await t.post('/content', { subjectId: w.subjects.MATH001, chapterId, kind: 'NOTES', title: 'Algebra notes', objective: 'Solve' });
    ok(m, 201);
    const v1 = await t.upload(`/content/${m.body.id}/versions`, PDF, 'n.pdf');
    ok(v1, 201);
    ok(await t.post(`/content/${m.body.id}/submit`));
    assert.equal((await pupil.me.get('/library')).body.length, 0);
    ok(await pupil.me.get(`/library/${m.body.id}/file`), 404);
    ok(await t.post(`/content/versions/${v1.body.id}/review`, { decision: 'APPROVE' }), 403);
    ok(await w.as.pHead.post(`/content/versions/${v1.body.id}/review`, { decision: 'APPROVE' }), 404);
    ok(await w.as.head.post(`/content/versions/${v1.body.id}/review`, { decision: 'APPROVE' }));
    assert.equal((await pupil.me.get('/library')).body.length, 1);
    ok(await pupil.me.get(`/library/${m.body.id}/file?download=1`), 403);

    const v2 = await t.upload(`/content/${m.body.id}/versions`, PDF, 'n2.pdf');
    ok(await t.post(`/content/${m.body.id}/submit`));
    ok(await w.as.head.post(`/content/versions/${v2.body.id}/review`, { decision: 'REJECT', reason: 'Fix page 2' }));
    const material = await db.material.findUniqueOrThrow({ where: { id: m.body.id } });
    assert.equal(material.publishedId, v1.body.id);
  });

  test('the Main Administrator adds a chapter and a lesson, and somebody else approves it', async () => {
    const a = w.as.admin;
    const chapter = await a.post('/content/chapters', { subjectId: w.subjects.MATH001, title: 'Added by the administrator' });
    ok(chapter, 201);
    const m = await a.post('/content', { subjectId: w.subjects.MATH001, chapterId: chapter.body.id, kind: 'NOTES', title: 'Office notes', objective: 'Read' });
    ok(m, 201);
    assert.equal(m.body.shared, true);
    const v = await a.upload(`/content/${m.body.id}/versions`, PDF, 'a.pdf');
    ok(v, 201);
    ok(await a.post(`/content/${m.body.id}/submit`));
    ok(await a.post(`/content/versions/${v.body.id}/review`, { decision: 'APPROVE' }), 403);
    ok(await w.as.head.post(`/content/versions/${v.body.id}/review`, { decision: 'APPROVE' }));
    assert.ok((await pupil.me.get('/library')).body.some((x: any) => x.id === m.body.id));
    assert.ok((await a.get(`/content?subject=${w.subjects.MATH001}`)).body.some((x: any) => x.id === m.body.id));
    ok(await a.patch(`/content/${m.body.id}`, { archived: true }));
  });

  test('a student who takes only some subjects sees only their lessons', async () => {
    const maths = (await db.material.findMany({ where: { subjectId: w.subjects.MATH001, publishedId: { not: null }, archived: false }, select: { id: true } })).map((x) => x.id);
    assert.ok(maths.length > 0);
    const seen = async () => ((await pupil.me.get('/library')).body as any[]).map((x) => x.id);
    assert.ok((await seen()).some((id) => maths.includes(id)));
    ok(await w.as.head.patch(`/students/${pupil.studentId}`, { subjectIds: [w.subjects.GEO005] }), 400);
    ok(await w.as.pHead.patch(`/students/${pupil.studentId}`, { subjectIds: [w.subjects.CHEM002] }), 404);
    ok(await w.as.head.patch(`/students/${pupil.studentId}`, { subjectIds: [w.subjects.CHEM002] }));
    assert.ok(!(await seen()).some((id) => maths.includes(id)));
    ok(await pupil.me.get(`/library/${maths[0]}/file`), 404);
    ok(await w.as.head.patch(`/students/${pupil.studentId}`, { subjectIds: [] }));
    assert.ok((await seen()).some((id) => maths.includes(id)));
  });

  test('a student of another combination does not see the material', async () => {
    const meg = await db.combination.findUniqueOrThrow({ where: { code: 'HEL' } });
    await db.student.update({ where: { id: outsider.studentId }, data: { combinationId: meg.id } });
    assert.equal((await outsider.me.get('/library')).body.length, 0);
    await db.student.update({ where: { id: outsider.studentId }, data: { combinationId: w.mcb.id } });
  });

  test('exam: answers stay hidden, marking is exact, three more attempts, then remedial', async () => {
    const t = w.as.teacher;
    const made = await t.post('/assessments/questions', {
      questions: [
        { type: 'MULTIPLE_CHOICE', chapterId, prompt: '2 + 2?', options: { choices: [{ id: 'a', text: '3' }, { id: 'b', text: '4' }] }, key: { correct: 'b' }, explanation: 'SECRET-EXPLANATION' },
        { type: 'NUMERICAL', chapterId, prompt: '10 / 4?', options: {}, key: { value: 2.5, tolerance: 0 } },
        { type: 'ESSAY', chapterId, prompt: 'Why?', options: {}, key: {} },
      ],
    });
    ok(made, 201);
    const base = { classId, subjectId: w.subjects.MATH001, termId: w.term.id, durationMinutes: 30, opensAt: new Date(Date.now() - 60_000).toISOString(), closesAt: new Date(Date.now() + 3_600_000).toISOString(), showAnswers: true };
    const a = await t.post('/assessments', { ...base, kind: 'CHAPTER_TEST', title: 'Objective', questions: made.body.ids.slice(0, 2).map((questionId: string) => ({ questionId, marks: 5 })) });
    ok(a, 201);
    ok(await pupil.me.post(`/my/assessments/${a.body.id}/start`), 404);
    ok(await t.post(`/assessments/${a.body.id}/publish`));
    ok(await outsider.me.post(`/my/assessments/${a.body.id}/start`), 404);
    const [q1, q2] = made.body.ids;

    for (let n = 1; n <= 4; n++) {
      const s = await pupil.me.post(`/my/assessments/${a.body.id}/start`);
      ok(s, 201);
      const again = await pupil.me.post(`/my/assessments/${a.body.id}/start`);
      assert.equal(again.body.attemptId, s.body.attemptId, 'opening twice continues the same attempt');
      const paper = await pupil.me.get(`/my/assessments/attempts/${s.body.attemptId}`);
      ok(paper);
      assert.ok(!/SECRET|"correct"|"key"|tolerance/.test(JSON.stringify(paper.body)), 'the paper must not contain answers');
      ok(await outsider.me.get(`/my/assessments/attempts/${s.body.attemptId}`), 404);
      ok(await pupil.me.put(`/my/assessments/attempts/${s.body.attemptId}/answers`, { answers: { [q1]: 'a', [q2]: 'nothing' } }));
      const result = await pupil.me.post(`/my/assessments/attempts/${s.body.attemptId}/submit`);
      ok(result);
      assert.equal(result.body.percentage, 0);
      assert.equal(result.body.next.state, n < 4 ? 'MAY_ATTEMPT' : 'REMEDIAL');
      assert.equal(/SECRET/.test(JSON.stringify(result.body)), n === 4, 'answers appear only when no attempts are left');
      ok(await pupil.me.put(`/my/assessments/attempts/${s.body.attemptId}/answers`, { answers: { [q1]: 'b' } }), 409);
    }
    ok(await pupil.me.post(`/my/assessments/${a.body.id}/start`), 409);
    const last = await db.attempt.findFirstOrThrow({ where: { assessmentId: a.body.id, number: 4 } });
    const result = await pupil.me.get(`/my/assessments/attempts/${last.id}/result`);
    assert.equal(result.body.weakTopics[0].title, 'Chapter 1: Algebra');
    assert.equal(result.body.weakTopics[0].materials.length, 1, 'recommends the approved notes');

    const e = await t.post('/assessments', { ...base, kind: 'MIDTERM', title: 'With essay', questions: [{ questionId: q1, marks: 5 }, { questionId: made.body.ids[2], marks: 5 }] });
    ok(await t.post(`/assessments/${e.body.id}/publish`));
    const s = await pupil.me.post(`/my/assessments/${e.body.id}/start`);
    ok(await pupil.me.put(`/my/assessments/attempts/${s.body.attemptId}/answers`, { answers: { [q1]: 'b', [made.body.ids[2]]: 'Because' } }));
    assert.equal((await pupil.me.post(`/my/assessments/attempts/${s.body.attemptId}/submit`)).body.status, 'PENDING_GRADING');
    ok(await w.as.teacher2.put(`/assessments/attempts/${s.body.attemptId}/grades`, { grades: [] }), 404);
    ok(await t.put(`/assessments/attempts/${s.body.attemptId}/grades`, { grades: [{ questionId: q1, marks: 5 }] }), 403);
    ok(await t.put(`/assessments/attempts/${s.body.attemptId}/grades`, { grades: [{ questionId: made.body.ids[2], marks: 6 }] }), 400);
    const graded = await t.put(`/assessments/attempts/${s.body.attemptId}/grades`, { grades: [{ questionId: made.body.ids[2], marks: 3 }] });
    ok(graded);
    assert.equal(graded.body.percentage, 80);
  });

  test('the time limit is kept by the server', async () => {
    const { Assessments } = await import('../dist/assessment.js');
    const q = await db.question.findFirstOrThrow({ where: { type: 'MULTIPLE_CHOICE' } });
    const a = await db.assessment.create({ data: { schoolId: w.own.id, classId, subjectId: w.subjects.MATH001!, termId: w.term.id, authorId: w.users.teacher.id, kind: 'QUIZ', title: 'Timed', durationMinutes: 1, passMark: 50, opensAt: new Date(Date.now() - 1000), closesAt: new Date(Date.now() + 3_600_000), published: true, questions: { create: [{ questionId: q.id, position: 0, marks: 2 }] } } });
    const s = await pupil.me.post(`/my/assessments/${a.id}/start`);
    ok(await pupil.me.put(`/my/assessments/attempts/${s.body.attemptId}/answers`, { answers: { [q.id]: 'b' } }));
    await db.attempt.update({ where: { id: s.body.attemptId }, data: { dueAt: new Date(Date.now() - 60_000) } });
    ok(await pupil.me.put(`/my/assessments/attempts/${s.body.attemptId}/answers`, { answers: { [q.id]: 'a' } }), 409);
    await app.get(Assessments).closeExpired();
    const done = await db.attempt.findUniqueOrThrow({ where: { id: s.body.attemptId } });
    assert.deepEqual([done.status, done.percentage], ['GRADED', 100]);
  });

  test('camera signals alone never change a mark', async () => {
    const q = await db.question.findFirstOrThrow({ where: { type: 'MULTIPLE_CHOICE' } });
    const a = await db.assessment.create({ data: { schoolId: w.own.id, classId, subjectId: w.subjects.MATH001!, termId: w.term.id, authorId: w.users.teacher.id, kind: 'QUIZ', title: 'Camera', durationMinutes: 10, passMark: 50, cameraRequired: true, opensAt: new Date(Date.now() - 1000), closesAt: new Date(Date.now() + 3_600_000), published: true, questions: { create: [{ questionId: q.id, position: 0, marks: 2 }] } } });
    assert.equal((await pupil.me.post(`/my/assessments/${a.id}/start`)).body.code, 'CAMERA_CONSENT');
    const id = (await pupil.me.post(`/my/assessments/${a.id}/start`, { cameraConsent: true })).body.attemptId;
    ok(await pupil.me.put(`/my/assessments/attempts/${id}/answers`, { answers: { [q.id]: 'b' } }));
    for (let i = 0; i < 6; i++) ok(await pupil.me.post(`/my/assessments/attempts/${id}/integrity`, { kind: 'POOR_LIGHTING' }));
    for (let i = 0; i < 5; i++) ok(await pupil.me.post(`/my/assessments/attempts/${id}/integrity`, { kind: 'LEFT_FRAME' }));
    const r = await pupil.me.post(`/my/assessments/attempts/${id}/submit`);
    assert.equal(r.body.status, 'UNDER_REVIEW');
    assert.equal((await db.attempt.findUniqueOrThrow({ where: { id } })).marks, 2, 'the mark is kept during review');
    const events = await db.integrityEvent.findMany({ where: { attemptId: id } });
    const poor = events.filter((e) => e.kind === 'POOR_LIGHTING').map((e) => e.id);
    const left = events.filter((e) => e.kind === 'LEFT_FRAME').map((e) => e.id);
    ok(await w.as.head.post(`/assessments/integrity/${id}/decide`, { confirmed: poor, note: 'x', voidAttempt: true }), 400);
    ok(await w.as.head.post(`/assessments/integrity/${id}/decide`, { confirmed: left.slice(0, 4), note: 'x', voidAttempt: true }), 400);
    ok(await w.as.head.post(`/assessments/integrity/${id}/decide`, { confirmed: [], note: 'Student explained', voidAttempt: false }));
    const cleared = await pupil.me.get(`/my/assessments/attempts/${id}/result`);
    assert.deepEqual([cleared.body.status, cleared.body.percentage], ['GRADED', 100]);
  });

  test('timetable refuses clashes, and the database does too', async () => {
    const t = w.as.teacher;
    ok(await t.put('/schedule/availability', { periods: [1, 2, 3, 4, 5, 6, 7].map((d) => ({ day: d, startMin: 480, endMin: 1080 })) }));
    const from = w.plus(2).toISOString().slice(0, 10);
    const body = { classId, subjectId: w.subjects.MATH001, teacherId: w.users.teacher.id, online: true, from, to: w.plus(17).toISOString().slice(0, 10), start: 540, end: 600 };
    const r = await w.as.head.post('/schedule/lessons', body);
    ok(r, 201);
    assert.equal(r.body.created, 3);
    ok(await w.as.head.post('/schedule/lessons', { ...body, start: 570, end: 630 }), 409);
    ok(await w.as.head.post('/schedule/lessons', { ...body, start: 1080, end: 1140 }), 409);
    ok(await w.as.head.post('/schedule/lessons', { ...body, start: 600, end: 660 }), 201);
    ok(await w.as.pHead.post('/schedule/lessons', body), 404);
    const l = await db.lesson.findFirstOrThrow({ where: { classId } });
    await assert.rejects(db.lesson.create({ data: { classId, subjectId: l.subjectId, teacherId: l.teacherId, startsAt: l.startsAt, endsAt: l.endsAt } }));
  });

  test('a lesson reminder goes out once, and again only if the lesson moves', async () => {
    const { Worker } = await import('../dist/worker.js');
    const worker = app.get(Worker);
    const lesson = await db.lesson.findFirstOrThrow({ where: { classId }, orderBy: { startsAt: 'asc' } });
    const now = new Date(lesson.startsAt.getTime() - 59 * 60_000);
    const count = () => db.notification.count({ where: { template: 'lesson.reminder' } });
    await worker.lessonReminders(new Date(lesson.startsAt.getTime() - 61 * 60_000));
    assert.equal(await count(), 0);
    await Promise.all([worker.lessonReminders(now), worker.lessonReminders(now)]);
    await worker.lessonReminders(now);
    assert.equal(await count(), 2, 'one teacher and one student');
  });

  test('attendance, reports and the head teacher signature', async () => {
    const lesson = await db.lesson.create({ data: { classId, subjectId: w.subjects.MATH001!, teacherId: w.users.teacher.id, startsAt: new Date(Date.now() - 7_200_000), endsAt: new Date(Date.now() - 3_600_000) } });
    ok(await w.as.teacher2.put(`/schedule/lessons/${lesson.id}/register`, { marks: [{ studentId: pupil.studentId, status: 'PRESENT' }] }), 404);
    ok(await w.as.teacher.put(`/schedule/lessons/${lesson.id}/register`, { marks: [{ studentId: outsider.studentId, status: 'PRESENT' }] }), 400);
    ok(await w.as.teacher.put(`/schedule/lessons/${lesson.id}/register`, { marks: [{ studentId: pupil.studentId, status: 'LATE' }] }));

    ok(await w.as.head.post('/reports/prepare', { classId, termId: w.term.id, kind: 'END_OF_TERM' }));
    const report = await db.academicReport.findFirstOrThrow({ where: { studentId: pupil.studentId } });
    const data = report.data as any;
    const maths = data.subjects.find((s: any) => s.name === 'Mathematics');
    assert.equal(maths.percentage, null, 'no weights are set, so no total is invented');
    assert.equal(maths.grade, null);
    assert.equal(data.attendance.percentage, 100);
    // The report that is still being written takes its marks from the same tests, without anybody copying them.
    const live = (await pupil.me.get('/reports/live/mine')).body.subjects.find((s: any) => s.name === 'Mathematics');
    assert.deepEqual(live.parts, maths.parts);
    assert.ok(live.parts.length > 0);
    ok(await pupil.me.get('/reports/live/mine/pdf'));
    ok(await outsider.me.get(`/reports/live/${pupil.studentId}/pdf`), 403);
    ok(await w.as.pHead.get(`/reports/live/${pupil.studentId}/pdf`), 404);
    assert.equal((await pupil.me.get('/reports/mine')).body.length, 0);
    ok(await pupil.me.get(`/reports/${report.id}/pdf`), 404);
    ok(await w.as.admin.post('/reports/approve', { ids: [report.id] }), 403);
    assert.equal((await w.as.pHead.post('/reports/approve', { ids: [report.id] })).body.approved, 0);
    assert.equal((await w.as.head.post('/reports/approve', { ids: [report.id] })).body.approved, 1);
    const pdf = await pupil.me.get(`/reports/${report.id}/pdf`);
    ok(pdf);
    assert.equal(pdf.raw.subarray(0, 5).toString(), '%PDF-');
    ok(await outsider.me.get(`/reports/${report.id}/pdf`), 404);
    assert.equal((await w.as.head.post('/reports/prepare', { classId, termId: w.term.id, kind: 'END_OF_TERM' })).body.alreadyApproved, 1);
  });

  test('online class: the teacher opens it, only the class may join', async () => {
    ok(await w.as.admin.put('/admin/settings/meetings.server', { value: 'https://meet.example.test' }));
    const lesson = await db.lesson.create({ data: { classId, subjectId: w.subjects.MATH001!, teacherId: w.users.teacher.id, online: true, startsAt: new Date(Date.now() + 300_000), endsAt: new Date(Date.now() + 3_600_000) } });
    ok(await pupil.me.post(`/schedule/lessons/${lesson.id}/join`), 409);
    ok(await w.as.teacher.post(`/schedule/lessons/${lesson.id}/join`));
    ok(await outsider.me.post(`/schedule/lessons/${lesson.id}/join`), 404);
    const j = await pupil.me.post(`/schedule/lessons/${lesson.id}/join`);
    ok(j);
    assert.match(j.body.url, /^https:\/\/meet\.example\.test\/learnhub-/);
    ok(await pupil.me.post(`/schedule/visits/${j.body.visitId}`), 204);
    ok(await w.as.teacher.post(`/schedule/lessons/${lesson.id}/end`));
    ok(await pupil.me.post(`/schedule/lessons/${lesson.id}/join`), 409);
  });

  test('a video is converted, streamed through a signed link, and cannot be downloaded', async () => {
    const { execFileSync } = await import('node:child_process');
    const { readFileSync, mkdtempSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { tmpdir } = await import('node:os');
    const ffmpeg = (await import('ffmpeg-static')).default as unknown as string;
    const file = join(mkdtempSync(join(tmpdir(), 'lh-')), 'v.mp4');
    execFileSync(ffmpeg, ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=15:duration=8', '-pix_fmt', 'yuv420p', file]);
    const t = w.as.teacher;
    const m = await t.post('/content', { subjectId: w.subjects.MATH001, chapterId, kind: 'VIDEO', title: 'Clip', objective: 'x' });
    const v = await t.upload(`/content/${m.body.id}/versions`, readFileSync(file), 'v.mp4');
    ok(v, 201);
    assert.equal((await t.post(`/content/${m.body.id}/submit`)).body.code, 'NEEDS_EXCEPTION');
    ok(await t.post(`/content/${m.body.id}/submit`, { exceptionReason: 'Short demonstration' }));
    const { Media } = await import('../dist/content.js');
    await app.get(Media).transcodeNext();
    const done = await db.materialVersion.findUniqueOrThrow({ where: { id: v.body.id } });
    assert.equal(done.videoState, 'READY', done.videoError ?? '');
    ok(await w.as.head.post(`/content/versions/${v.body.id}/review`, { decision: 'APPROVE' }));
    const open = await pupil.me.get(`/library/${m.body.id}/open`);
    ok(open);
    const player = new Client(app);
    const path = (open.body.url as string).replace('/api', '');
    const master = await player.get(path);
    ok(master);
    assert.match(master.raw.toString(), /240p\.m3u8[\s\S]*360p\.m3u8/);
    const segment = await player.get(path.replace('master.m3u8', '240p_0000.ts'));
    ok(segment);
    assert.ok(segment.raw.length > 1000);
    ok(await player.get(path.replace(/\/(\d{10})\//, (_, e) => `/${Number(e) + 9999}/`)), 403);
    ok(await player.get(path.replace('master.m3u8', '..%2f..%2fx')), 404);
    ok(await pupil.me.get(`/library/${m.body.id}/file`), 403);
  });

  test('a video from YouTube goes through approval and opens in the library', async () => {
    const t = w.as.teacher;
    const m = await t.post('/content', { subjectId: w.subjects.MATH001, chapterId, kind: 'VIDEO', title: 'From YouTube', objective: 'x' });
    ok(await t.post(`/content/${m.body.id}/youtube`, { link: 'https://example.com/watch?v=aqz-KE-bpKQ', minutes: 40 }), 400);
    ok(await w.as.teacher2.post(`/content/${m.body.id}/youtube`, { link: 'https://youtu.be/aqz-KE-bpKQ', minutes: 40 }), 404);
    const v = await t.post(`/content/${m.body.id}/youtube`, { link: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=5', minutes: 40 });
    ok(v, 201);
    ok(await t.post(`/content/${m.body.id}/submit`));
    ok(await pupil.me.get(`/library/${m.body.id}/open`), 404);
    ok(await w.as.head.post(`/content/versions/${v.body.id}/review`, { decision: 'APPROVE' }));
    const open = await pupil.me.get(`/library/${m.body.id}/open`);
    ok(open);
    assert.equal(open.body.youtubeId, 'aqz-KE-bpKQ');
    ok(await pupil.me.get(`/library/${m.body.id}/file`), 403);
    ok(await pupil.me.post(`/library/${m.body.id}/progress`, { seconds: 1, done: true }));
    assert.ok((await db.lessonProgress.findFirstOrThrow({ where: { studentId: pupil.studentId, materialId: m.body.id } })).completedAt);
  });

  test('personal session: booked, admitted by the teacher, paid apart from the fees, and opened', async () => {
    const options = await pupil.me.get('/sessions/options');
    ok(options);
    assert.equal(options.body.price, 5_000);
    const maths = options.body.subjects.find((s: any) => s.id === w.subjects.MATH001);
    assert.equal(maths.teachers[0].id, w.users.teacher.id);
    await db.teacherAvailability.deleteMany({ where: { teacherId: w.users.teacher.id } });
    await db.teacherAvailability.createMany({ data: [1, 2, 3, 4, 5, 6, 7].map((day) => ({ teacherId: w.users.teacher.id, day, startMin: 480, endMin: 1020 })) });
    const days = (await pupil.me.get(`/sessions/times?teacherId=${w.users.teacher.id}`)).body;
    const pick = { subjectId: w.subjects.MATH001, teacherId: w.users.teacher.id, date: days[2].date, start: days[2].starts[0], blocks: 1, topic: 'Logarithms' };
    ok(await pupil.me.post('/sessions', { ...pick, start: 60 }), 409);
    const booked = await Promise.all([pupil.me.post('/sessions', pick), pupil.me.post('/sessions', pick)]);
    assert.deepEqual(booked.map((r) => r.status).sort(), [201, 409], 'one hour is booked once');
    const { id } = booked.find((r) => r.status === 201)!.body;

    // Everyone in charge at this school hears of it, and nobody at the other school.
    const told = await db.notification.findMany({ where: { template: { in: ['session.staff', 'session.requested'] } }, select: { userId: true } });
    for (const who of ['admin', 'head', 'affairs', 'accountant', 'teacher'] as const) assert.ok(told.some((n) => n.userId === w.users[who].id), who);
    assert.ok(!told.some((n) => n.userId === w.users.pHead.id || n.userId === w.users.teacher2.id));
    ok(await outsider.me.post(`/sessions/${id}/cancel`, { note: 'x' }), 404);
    assert.equal((await w.as.pHead.get('/sessions')).body.sessions.length, 0);
    ok(await w.as.head.post(`/sessions/${id}/admit`), 403);
    ok(await w.as.teacher2.post(`/sessions/${id}/admit`), 404);

    const before = (await pupil.me.get('/finance/mine')).body.summary;
    ok(await w.as.teacher.post(`/sessions/${id}/admit`));
    ok(await w.as.teacher.post(`/sessions/${id}/decline`, { note: 'x' }), 409);
    const after = (await pupil.me.get('/finance/mine')).body.summary;
    assert.deepEqual([after.totalFees, after.balance, after.sessionsDue], [before.totalFees, before.balance, 5_000], 'the usual fees do not change');

    const claim = (amount: string, reference: string) => pupil.me.upload('/finance/claims', PDF, 'p.pdf', { amount, channel: 'MOMO', reference, paidAt: w.today, sessionId: id });
    ok(await claim('4000', 'SES1'), 400);
    const paid = await claim('5000', 'SES2');
    ok(paid, 201);
    await db.personalSession.update({ where: { id }, data: { startsAt: new Date(Date.now() + 300_000), endsAt: new Date(Date.now() + 7_500_000) } });
    ok(await w.as.teacher.post(`/sessions/${id}/join`), 409);
    ok(await w.as.accountant.post(`/finance/claims/${paid.body.id}/verify`, { checkedAgainstRecords: true }));
    const settled = (await pupil.me.get('/finance/mine')).body.summary;
    assert.deepEqual([settled.paid, settled.sessionsDue], [before.paid, 0]);
    ok(await pupil.me.post(`/sessions/${id}/join`), 409);
    ok(await w.as.teacher.post(`/sessions/${id}/join`));
    const room = await pupil.me.post(`/sessions/${id}/join`);
    ok(room);
    assert.match(room.body.url, /^https:\/\/meet\.example\.test\/learnhub-/);
    ok(await w.as.head.post(`/sessions/${id}/join`), 403);
    ok(await w.as.teacher.post(`/sessions/${id}/end`));
    const o = (await w.as.accountant.get('/finance/overview')).body;
    assert.deepEqual(o.sessions, { charged: 5_000, paid: 5_000 });
  });

  test('a cancelled session takes its charge back, and the money paid counts for the usual fees', async () => {
    const days = (await pupil.me.get(`/sessions/times?teacherId=${w.users.teacher.id}&blocks=2`)).body;
    const r = await pupil.me.post('/sessions', { subjectId: w.subjects.MATH001, teacherId: w.users.teacher.id, date: days[4].date, start: days[4].starts[0], blocks: 2, topic: 'x' });
    ok(r, 201);
    assert.equal(r.body.price, 10_000);
    const clash = await w.as.head.post('/schedule/lessons', { classId, subjectId: w.subjects.MATH001, teacherId: w.users.teacher.id, online: true, from: days[4].date, to: days[4].date, start: days[4].starts[0], end: days[4].starts[0] + 60 });
    ok(clash, 409);
    assert.match(JSON.stringify(clash.body), /personal session/);
    const before = (await pupil.me.get('/finance/mine')).body.summary;
    ok(await w.as.teacher.post(`/sessions/${r.body.id}/admit`));
    const c = await pupil.me.upload('/finance/claims', PDF, 'p.pdf', { amount: '10000', channel: 'MOMO', reference: 'SES3', paidAt: w.today, sessionId: r.body.id });
    ok(await w.as.accountant.post(`/finance/claims/${c.body.id}/verify`, { checkedAgainstRecords: true }));
    ok(await w.as.accountant.post(`/sessions/${r.body.id}/cancel`, { note: 'x' }), 403);
    ok(await w.as.affairs.post(`/sessions/${r.body.id}/cancel`, { note: 'The teacher is ill' }));
    const after = (await pupil.me.get('/finance/mine')).body.summary;
    assert.deepEqual([after.totalFees, after.paid, after.sessionsDue], [before.totalFees, before.paid + 10_000, 0]);
    ok(await pupil.me.post(`/sessions/${r.body.id}/cancel`, { note: 'x' }), 409);
  });

  test('a request nobody answers is closed once its time has come', async () => {
    const days = (await pupil.me.get(`/sessions/times?teacherId=${w.users.teacher.id}`)).body;
    const r = await pupil.me.post('/sessions', { subjectId: w.subjects.MATH001, teacherId: w.users.teacher.id, date: days[6].date, start: days[6].starts[0], blocks: 1, topic: 'x' });
    ok(r, 201);
    const { PersonalSessions } = await import('../dist/sessions.js');
    await app.get(PersonalSessions).tidy(new Date(Date.now() + 40 * 86_400_000));
    assert.equal((await db.personalSession.findUniqueOrThrow({ where: { id: r.body.id } })).status, 'CANCELLED');
  });

  test('a suspended student loses access at once', async () => {
    ok(await w.as.affairs.patch(`/students/${pupil.studentId}`, { status: 'SUSPENDED' }));
    ok(await pupil.me.get('/library'), 403);
    ok(await pupil.me.get('/my/assessments'), 403);
  });
});

describe('photos, agreements, documents, weekly reports, certificates and monthly classes', () => {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const isPdf = (r: { status: number; body: unknown; raw: Buffer }) => { ok(r as any); assert.equal(r.raw.subarray(0, 5).toString(), '%PDF-'); };
  let s: Awaited<ReturnType<typeof enrolled>>;
  let other: Awaited<ReturnType<typeof enrolled>>;
  before(async () => {
    // Earlier tests used up the registrations allowed from one address.
    await db.rateLimit.deleteMany();
    s = await enrolled(90, null);
    other = await enrolled(91, null);
  });

  test('students pay into the account in the settings, with their student ID as reference', async () => {
    const before = await s.me.get('/finance/mine');
    assert.equal(before.body.payTo.reference, (await db.student.findUniqueOrThrow({ where: { id: s.studentId } })).registrationNumber);
    const setting = { bank: 'Test Bank', account: '000111222', payee: 'Test Payee', code: '*1*2#' };
    ok(await w.as.accountant.put('/admin/settings/payment.ekash', { value: setting }), 403);
    ok(await w.as.admin.put('/admin/settings/payment.ekash', { value: setting }));
    const now = await s.me.get('/finance/mine');
    for (const [k, v] of Object.entries(setting)) assert.equal(now.body.payTo[k], v);
  });

  test('a student adds a photo, and only the right staff can download the registration form', async () => {
    ok(await s.me.upload('/records/photo', Buffer.from('not a picture'), 'photo.png'), 400);
    ok(await s.me.upload('/records/photo', PNG, 'photo.png'), 201);
    assert.equal((await s.me.get('/auth/me')).body.hasPhoto, true);
    isPdf(await s.me.get('/records/registration-form'));
    for (const c of [w.as.head, w.as.affairs, w.as.admin]) isPdf(await c.get(`/records/students/${s.studentId}/registration-form`));
    ok(await w.as.head.get(`/records/students/${s.studentId}/photo`));
    for (const c of [w.as.pHead, w.as.pAffairs]) ok(await c.get(`/records/students/${s.studentId}/registration-form`), 404);
    for (const c of [w.as.teacher, w.as.accountant, other.me]) ok(await c.get(`/records/students/${s.studentId}/registration-form`), 403);
    assert.equal((await w.as.affairs.get('/students?q=Applicant%2090')).body[0].hasPhoto, true);
  });

  test('an agreement is signed once, and a new version must be signed again', async () => {
    const a = (await s.me.get('/records/agreement')).body;
    assert.equal(a.audience, 'STUDENT');
    ok(await s.me.post('/records/agreement/sign', { agreementId: a.id, agree: false }), 400);
    ok(await s.me.post('/records/agreement/sign', { agreementId: a.id, agree: true }));
    ok(await s.me.post('/records/agreement/sign', { agreementId: a.id, agree: true }), 409);
    isPdf(await s.me.get('/records/agreement/pdf'));
    assert.equal((await s.me.get('/auth/me')).body.agreementDue, false);
    isPdf(await w.as.head.get(`/records/agreements/${s.userId}/pdf`));
    ok(await w.as.pHead.get(`/records/agreements/${s.userId}/pdf`), 404);
    ok(await w.as.teacher.get(`/records/agreements/${s.userId}/pdf`), 403);
    ok(await w.as.head.post('/records/agreements', { audience: 'STUDENT', title: 'New', body: '# One\nText that is long enough to be an agreement.' }), 403);
    ok(await w.as.admin.post('/records/agreements', { audience: 'STUDENT', title: 'New', body: '# One\nText that is long enough to be an agreement.' }), 201);
    ok(await s.me.post('/records/agreement/sign', { agreementId: a.id, agree: true }), 409);
    assert.equal((await s.me.get('/auth/me')).body.agreementDue, true);
    ok(await s.me.post('/records/agreement/sign', { agreementId: (await s.me.get('/records/agreement')).body.id, agree: true }));
  });

  test('office documents are for staff, and reach a teacher or student only when shared', async () => {
    ok(await w.as.head.upload('/documents', PDF, 'manual.pdf', { title: 'Manual', kind: 'PROCEDURE' }), 403);
    const doc = await w.as.admin.upload('/documents', PDF, 'manual.pdf', { title: 'Manual', kind: 'PROCEDURE', forStaff: 'true' });
    ok(doc, 201);
    const secret = await w.as.admin.upload('/documents', PDF, 'letter.pdf', { title: 'Letter', kind: 'TEMPLATE', forStaff: 'false' });
    const sees = async (c: Client) => (await c.get('/documents')).body.map((d: any) => d.title).sort();
    for (const c of [w.as.head, w.as.accountant, w.as.affairs]) assert.deepEqual(await sees(c), ['Manual']);
    for (const c of [w.as.teacher, s.me]) { assert.deepEqual(await sees(c), []); ok(await c.get(`/documents/${doc.body.id}/file`), 404); }
    ok(await w.as.head.get(`/documents/${secret.body.id}/file`), 404);
    ok(await w.as.head.post(`/documents/${doc.body.id}/share`, { userIds: [w.users.teacher.id] }), 403);
    ok(await w.as.admin.post(`/documents/${doc.body.id}/share`, { userIds: [w.users.teacher.id, s.userId] }));
    for (const c of [w.as.teacher, s.me]) { assert.deepEqual(await sees(c), ['Manual']); ok(await c.get(`/documents/${doc.body.id}/file`)); }
    assert.deepEqual((await w.as.teacher.get('/documents')).body[0].shares, [], 'names of other people stay private');
    ok(await w.as.admin.post(`/documents/${doc.body.id}/unshare`, { userId: s.userId }));
    ok(await s.me.get(`/documents/${doc.body.id}/file`), 404);
    ok(await w.as.admin.patch(`/documents/${doc.body.id}`, { archived: true }));
    ok(await w.as.teacher.get(`/documents/${doc.body.id}/file`), 404);
    for (const name of ['registration-form', 'school-report', 'certificate', 'weekly-report', 'agreement']) isPdf(await w.as.head.get(`/documents/samples/${name}`));
  });

  test('everyone has a weekly report, and a student report is private', async () => {
    for (const c of [...Object.values(w.as), s.me]) {
      const list = await c.get('/weekly-reports');
      ok(list);
      ok(await c.get(`/weekly-reports/${list.body.weeks[0].week}`));
      isPdf(await c.get(`/weekly-reports/${list.body.weeks[0].week}/pdf`));
    }
    ok(await w.as.head.get(`/weekly-reports?studentId=${s.studentId}`));
    ok(await w.as.pHead.get(`/weekly-reports?studentId=${s.studentId}`), 404);
    for (const c of [w.as.teacher, other.me]) ok(await c.get(`/weekly-reports?studentId=${s.studentId}`), 403);
  });

  test('a certificate needs full payment, and only Student Affairs downloads it', async () => {
    const ask = { studentId: s.studentId, kind: 'YEAR', completed: true };
    ok(await w.as.affairs.post('/certificates', { ...ask, reason: 'Test' }), 409);
    const { balance } = (await s.me.get('/finance/mine')).body.summary;
    ok(await w.as.accountant.post(`/finance/claims/${await pay(s, balance, 'CERT90')}/verify`, { checkedAgainstRecords: true }));
    const ready = (await w.as.affairs.get(`/certificates/students/${s.studentId}`)).body;
    assert.equal(ready.blocked, null);
    assert.ok(ready.YEAR.length > 0, 'the last report is missing');
    ok(await w.as.affairs.post('/certificates', ask), 400);
    ok(await w.as.head.post('/certificates', { ...ask, reason: 'Test' }), 403);
    ok(await w.as.pAffairs.post('/certificates', { ...ask, reason: 'Test' }), 404);
    const c = await w.as.affairs.post('/certificates', { ...ask, reason: 'Results were checked on paper' });
    ok(c, 201);
    assert.match(c.body.number, /^CERT-\d{4}-\d{5}$/);
    const kept = await db.certificate.findUniqueOrThrow({ where: { id: c.body.id } });
    assert.equal((kept.data as any).student, 'Applicant 90');
    isPdf(await w.as.affairs.get(`/certificates/${c.body.id}/pdf?download=1`));
    isPdf(await s.me.get(`/certificates/${c.body.id}/pdf`));
    ok(await s.me.get(`/certificates/${c.body.id}/pdf?download=1`), 403);
    ok(await other.me.get(`/certificates/${c.body.id}/pdf`), 404);
    ok(await w.as.pAffairs.get(`/certificates/${c.body.id}/pdf`), 404);
    ok(await w.as.affairs.post(`/certificates/${c.body.id}/withdraw`, { note: 'Wrong name' }));
    assert.deepEqual((await s.me.get('/certificates/mine')).body, []);
    ok(await s.me.get(`/certificates/${c.body.id}/pdf`), 404);
  });

  test('monthly classes keep their weekday, and attendance is taken on the day', async () => {
    const { monthlyDates } = await import('../dist/office.js');
    assert.deepEqual(monthlyDates('2027-01-02', 3), ['2027-01-02', '2027-02-06', '2027-03-06']);
    assert.deepEqual(monthlyDates('2027-01-30', 2), ['2027-01-30', '2027-02-27']);
    const plan = { title: 'Monthly class', place: 'Office', date: w.today, start: 540, end: 840, months: 3 };
    ok(await w.as.teacher.post('/office-classes', plan), 403);
    ok(await w.as.head.post('/office-classes', plan), 201);
    const mine = (await s.me.get('/office-classes')).body;
    assert.equal(mine.length, 3);
    assert.equal((await w.as.pHead.get('/office-classes')).body.length, 0);
    const first = mine[0].id;
    await db.officeClass.update({ where: { id: first }, data: { startsAt: new Date(Date.now() - 3_600_000), endsAt: new Date(Date.now() + 3_600_000) } });
    ok(await s.me.get(`/office-classes/${first}/register`), 403);
    ok(await w.as.teacher.put(`/office-classes/${mine[2].id}/register`, { marks: [{ studentId: s.studentId, status: 'PRESENT' }] }), 409);
    ok(await w.as.teacher.put(`/office-classes/${first}/register`, { marks: [{ studentId: s.studentId, status: 'PRESENT' }] }));
    assert.equal((await s.me.get('/office-classes')).body.find((c: any) => c.id === first).mine, 'PRESENT');
    ok(await w.as.head.post(`/office-classes/${mine[1].id}/cancel`, { note: 'Holiday' }));
  });
});

describe('first passwords and accounts', () => {
  test('a person given a first password must choose their own before anything else', async () => {
    const u = await db.user.create({ data: { email: 'first@example.test', fullName: 'First Password', role: 'TEACHER', schoolId: w.own.id, status: 'ACTIVE', passwordHash: w.passwordHash, mustChangePassword: true } });
    const c = await new Client(app).login(u.email);
    const r = await c.get('/dashboard');
    ok(r, 403);
    assert.equal(r.body.code, 'PASSWORD_CHANGE');
    assert.equal((await c.get('/auth/me')).body.mustChangePassword, true);
    ok(await c.post('/auth/password', { current: 'wrong-password-1', password: 'Fresh-pass-2027' }), 403);
    ok(await c.post('/auth/password', { current: PASSWORD, password: PASSWORD }), 400);
    ok(await c.post('/auth/password', { current: PASSWORD, password: 'Fresh-pass-2027' }));
    ok(await c.get('/dashboard'));
    assert.equal((await c.get('/auth/me')).body.mustChangePassword, false);
  });

  test('the Main Administrator changes a staff email, and nobody else can', async () => {
    const u = await db.user.findUniqueOrThrow({ where: { email: 'first@example.test' } });
    ok(await w.as.head.patch(`/admin/users/${u.id}`, { email: 'first.new@example.test' }), 403);
    ok(await w.as.admin.patch(`/admin/users/${u.id}`, { email: w.users.teacher.email }), 409);
    ok(await w.as.admin.patch(`/admin/users/${u.id}`, { email: 'First.New@Example.test' }));
    await new Client(app).login('first.new@example.test', 'Fresh-pass-2027');
    assert.ok(await db.auditLog.findFirst({ where: { action: 'user.changed', entityId: u.id } }));
  });

  test('accountants get one daily list of late and soon-due payments with student IDs', async () => {
    const { Worker } = await import('../dist/worker.js');
    const worker = app.get(Worker);
    await worker.paymentReminders();
    await worker.paymentReminders();
    const told = await db.notification.findMany({ where: { template: { in: ['payment.due', 'payment.overdue'] } }, select: { userId: true } });
    const lists = await db.notification.findMany({ where: { template: 'payment.list' } });
    if (told.length === 0) { assert.equal(lists.length, 0); return; }
    const accountants = await db.user.count({ where: { role: 'ACCOUNTANT', status: 'ACTIVE' } });
    assert.equal(lists.length, accountants);
    const one = await db.student.findFirstOrThrow({ where: { userId: told[0]!.userId } });
    if (one.registrationNumber) assert.ok(lists[0]!.body.includes(one.registrationNumber));
  });
});

describe('demo students', () => {
  test('the Main Administrator removes demo students with all their records, and real students stay', async () => {
    const demo = await enrolled(97, null);
    await db.user.update({ where: { id: demo.userId }, data: { email: 'student97@demo.learnhub.test' } });
    const real = await db.student.findFirst({ where: { id: { not: demo.studentId }, ledger: { some: {} } } }) ?? await db.student.findUniqueOrThrow({ where: { id: (await enrolled(98, null)).studentId } });
    const realLedger = await db.ledgerEntry.count({ where: { studentId: real.id } });
    const students = await db.student.count();
    const files = (await db.document.findMany({ where: { application: { userId: demo.userId } } })).length;
    assert.ok(files > 0);

    ok(await w.as.head.get('/admin/demo'), 403);
    assert.equal((await w.as.admin.get('/admin/demo')).body.students, 1);
    ok(await w.as.admin.post('/admin/demo/remove', { confirm: 'yes' }), 400);
    const r = await w.as.admin.post('/admin/demo/remove', { confirm: 'REMOVE DEMO STUDENTS' });
    ok(r);
    assert.equal(r.body.students, 1);
    assert.ok(r.body.records > 5 && r.body.files >= files);

    assert.equal(await db.user.count({ where: { id: demo.userId } }), 0);
    assert.equal(await db.ledgerEntry.count({ where: { studentId: demo.studentId } }), 0);
    assert.equal(await db.student.count(), students - 1);
    assert.equal(await db.ledgerEntry.count({ where: { studentId: real.id } }), realLedger);
    assert.equal((await w.as.admin.get('/admin/demo')).body.students, 0);
    assert.ok(await db.auditLog.findFirst({ where: { action: 'demo.students_removed' } }));
    // The exception is for demo students only: a real payment line still cannot be removed.
    await assert.rejects(db.$transaction(async (tx) => {
      await tx.$queryRawUnsafe(`SELECT set_config('learnhub.removing_demo', 'on', true)`);
      await tx.ledgerEntry.deleteMany({ where: { studentId: real.id } });
    }), /append-only/);
  });
});

describe('dashboards, enquiries and messages', () => {
  test('every role gets its dashboard', async () => {
    for (const c of Object.values(w.as)) ok(await c.get('/dashboard'));
    ok(await w.as.admin.get('/system/status'));
    ok(await w.as.admin.get('/admin/audit'));
    ok(await w.as.admin.get('/admin/settings'));
  });

  test('an enquiry is saved and forwarded once to the official address', async () => {
    const { Notifier } = await import('../dist/notifications.js');
    ok(await new Client(app).post('/public/contact', { name: 'Visitor', email: 'visitor@example.test', message: 'Hello' }), 202);
    await app.get(Notifier).forwardEnquiries();
    const list = await w.as.affairs.get('/public/enquiries');
    ok(list);
    assert.ok(list.body[0].forwardedAt);
    ok(await w.as.pAffairs.get('/public/enquiries'), 403);
  });

  test('messages are delivered, and one-time links are not kept', async () => {
    const { Notifier } = await import('../dist/notifications.js');
    while (await app.get(Notifier).deliver());
    assert.equal(await db.notificationDelivery.count({ where: { status: { not: 'SENT' } } }), 0);
    assert.equal(await db.notification.count({ where: { body: { contains: 'token=' } } }), 0);
  });
});
