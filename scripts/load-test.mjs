// Measures LearnHub with many students at once: node scripts/load-test.mjs [students] [seconds]
// Every student signs in, reads, streams video and sits the same test at the same moment, on one copy with invented data.
import { execFileSync } from 'node:child_process';
import { cpus, totalmem } from 'node:os';
import pg from 'pg';
import { record } from './record.mjs';
import { startStack } from './stack.mjs';

const USERS = Number(process.argv[2] ?? 300);
const SECONDS = Number(process.argv[3] ?? 180);
const API = 'http://127.0.0.1:4400';
const WEB = 'http://localhost:3400';
const PROCESSES = 4;
const started = new Date();
const stack = await startStack({ api: 4400, web: 3400, processes: PROCESSES });
const db = new pg.Client({ connectionString: stack.env.DATABASE_URL });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const think = () => sleep(1000 + Math.random() * 3000);
const times = new Map();
const problems = [];
let total = 0;

async function call(name, token, method, address, body) {
  const at = performance.now();
  let status = 0;
  let data;
  try {
    const res = await fetch(address, { method, signal: AbortSignal.timeout(60_000), headers: { 'x-learnhub': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    status = res.status;
    const bytes = await res.arrayBuffer();
    data = res.headers.get('content-type')?.includes('json') ? JSON.parse(Buffer.from(bytes).toString()) : Buffer.from(bytes);
  } catch (e) { data = { message: String(e) }; }
  total++;
  if (!times.has(name)) times.set(name, []);
  times.get(name).push(performance.now() - at);
  if (status < 200 || status >= 300) problems.push(`${name}: ${status} ${data?.message ?? ''}`);
  return data;
}

let code = 1;
try {
  await db.connect();
  // Copies of the demo student, each with an own account, class place and fee record.
  await db.query(`INSERT INTO "User" (id, email, "fullName", "passwordHash", role, status) SELECT gen_random_uuid(), 'load' || i || '@demo.learnhub.test', 'Load Student ' || i, u."passwordHash", 'STUDENT', 'ACTIVE' FROM "User" u, generate_series(1, $1::int) i WHERE u.email = 'student@demo.learnhub.test'`, [USERS]);
  await db.query(`INSERT INTO "Student" (id, "userId", "learnerType", "schoolId", "combinationId", "classId", "registrationNumber", status, "registeredAt") SELECT gen_random_uuid(), n.id, s."learnerType", s."schoolId", s."combinationId", s."classId", 'LOAD/' || n.email, 'ACTIVE', now() FROM "User" n, "Student" s JOIN "User" u ON u.id = s."userId" WHERE u.email = 'student@demo.learnhub.test' AND n.email LIKE 'load%'`);
  await db.query(`INSERT INTO "TermBilling" SELECT (jsonb_populate_record(b, jsonb_build_object('id', gen_random_uuid(), 'studentId', s.id))).* FROM "TermBilling" b JOIN "Student" d ON d.id = b."studentId" JOIN "User" u ON u.id = d."userId", "Student" s WHERE u.email = 'student@demo.learnhub.test' AND s."registrationNumber" LIKE 'LOAD/%'`);
  await db.query(`INSERT INTO "LedgerEntry" ("id", "studentId", "kind", "amount", "description") SELECT gen_random_uuid(), s.id, l.kind, l.amount, l.description FROM "LedgerEntry" l JOIN "Student" d ON d.id = l."studentId" JOIN "User" u ON u.id = d."userId", "Student" s WHERE u.email = 'student@demo.learnhub.test' AND l.kind <> 'PAYMENT' AND s."registrationNumber" LIKE 'LOAD/%'`);
  // Converting the sample videos uses the whole computer, so the students come when it is finished.
  for (let i = 0; i < 300; i++) { if (!(await db.query(`SELECT 1 FROM "MaterialVersion" WHERE "videoState" IN ('QUEUED', 'PROCESSING')`)).rowCount) break; await sleep(1000); }

  console.log(`${USERS} students for ${SECONDS} seconds`);
  const start = Date.now();
  const examAt = start + SECONDS * 400;
  const end = start + SECONDS * 1000;
  let done = 0;
  const student = async (n) => {
    await sleep((n / USERS) * Math.min(30_000, SECONDS * 200));
    await call('Open the sign-in page', null, 'GET', `${WEB}/login`);
    const { token } = await call('Sign in', null, 'POST', `${API}/api/auth/login`, { email: `load${n}@demo.learnhub.test`, password: stack.password, client: 'mobile' });
    if (!token) return;
    const get = (name, path) => call(name, token, 'GET', `${API}/api${path}`);
    await get('Load the account', '/auth/me');
    let sat = false;
    let seen = false;
    while (Date.now() < end) {
      if (!sat && Date.now() > examAt) {
        sat = true;
        const list = await get('List of tests', '/my/assessments');
        const test = list.find?.((a) => a.title.startsWith('Sequences'));
        if (!test) continue;
        const { attemptId } = await call('Start a test', token, 'POST', `${API}/api/my/assessments/${test.id}/start`, { cameraConsent: false });
        const paper = await get('Load the questions', `/my/assessments/attempts/${attemptId}`);
        if (!paper.questions) continue;
        for (const q of paper.questions) {
          const answer = q.type === 'MULTIPLE_CHOICE' ? q.options.choices.find((c) => c.text === '39').id : q.type === 'TRUE_FALSE' ? true : q.prompt.includes('sum') ? '210' : '2';
          await sleep(1500 + Math.random() * 2000);
          await call('Save an answer', token, 'PUT', `${API}/api/my/assessments/attempts/${attemptId}/answers`, { answers: { [q.id]: answer } });
        }
        await call('Send a test', token, 'POST', `${API}/api/my/assessments/attempts/${attemptId}/submit`, {});
        const result = await get('See the result', `/my/assessments/attempts/${attemptId}/result`);
        if (result.percentage === 100) done++;
        continue;
      }
      await get('Home page data', '/dashboard');
      await think();
      const rows = await get('Library', '/library');
      if (!seen && Array.isArray(rows)) { seen = true; for (const r of rows.filter((x) => x.poster?.startsWith('/')).slice(0, 4)) await call('Picture of a video', null, 'GET', `${API}${r.poster}`); }
      const pick = Array.isArray(rows) && rows.length ? rows[Math.floor(Math.random() * rows.length)] : null;
      if (pick) {
        const o = await get('Open a lesson', `/library/${pick.id}/open`);
        if (o.kind === 'VIDEO' && o.url) { // a YouTube video has no address of ours
          const base = `${API}${o.url.slice(0, o.url.lastIndexOf('/') + 1)}`;
          await call('Video playlist', null, 'GET', `${base}master.m3u8`);
          await call('Video playlist', null, 'GET', `${base}360p.m3u8`);
          for (const p of ['0000', '0001']) { await call('Video piece (6 seconds)', null, 'GET', `${base}360p_${p}.ts`); await sleep(2000); }
        } else if (o.url) await get('Read notes', o.url.replace('/api', ''));
        await call('Save progress', token, 'POST', `${API}/api/library/${pick.id}/progress`, { seconds: 30 });
      }
      await think();
      await get('Timetable', `/schedule?from=${new Date().toISOString().slice(0, 10)}&to=${new Date(Date.now() + 6 * 864e5).toISOString().slice(0, 10)}`);
      await get('Messages', '/notifications');
      await think();
      await get('Fees', '/finance/mine');
    }
  };
  await Promise.all(Array.from({ length: USERS }, (_, i) => student(i + 1)));
  const seconds = (Date.now() - start) / 1000;
  let cpu = null;
  let memory = null;
  if (process.platform === 'win32') {
    const [c, m] = execFileSync('powershell.exe', ['-NoProfile', '-Command', `$ids=@(${stack.apiPid})+@(Get-CimInstance Win32_Process -Filter 'ParentProcessId=${stack.apiPid}' | % ProcessId); $p=Get-Process -Id $ids; '{0};{1}' -f [int]($p | % {$_.TotalProcessorTime.TotalSeconds} | Measure-Object -Sum).Sum,[int](($p | Measure-Object PeakWorkingSet64 -Sum).Sum/1MB)`], { encoding: 'utf8' }).trim().split(';').map(Number);
    cpu = c; memory = m;
  }
  const { rows: [kept] } = await db.query(`SELECT count(*)::int AS n FROM "Attempt" a JOIN "Student" s ON s.id = a."studentId" WHERE s."registrationNumber" LIKE 'LOAD/%' AND a.status = 'GRADED' AND a.percentage = 100`);

  const at = (list, p) => Math.round(list[Math.min(list.length - 1, Math.ceil(list.length * p) - 1)]);
  const all = [];
  const rows = [...times].map(([name, list]) => { list.sort((a, b) => a - b); all.push(...list); return { name, count: list.length, p50: at(list, 0.5), p95: at(list, 0.95), max: at(list, 1) }; });
  all.sort((a, b) => a - b);
  console.table(rows);
  const reasons = Object.entries(Object.groupBy(problems, (p) => p)).map(([k, v]) => `${v.length} x ${k}`);
  console.log(reasons.join('\n'));
  const cases = [
    { name: `${USERS} students signed in and stayed active together`, ok: (times.get('Sign in')?.length ?? 0) === USERS && !problems.some((p) => p.startsWith('Sign in')) },
    { name: 'Every request was answered without an error', ok: problems.length === 0 },
    { name: `All ${USERS} tests were saved, sent and marked correctly`, ok: done === USERS && kept.n === USERS },
    ...rows.map((r) => ({ name: `${r.name}: 95 of 100 within ${r.name === 'Sign in' ? 3 : 1} s (measured ${r.p95} ms, middle ${r.p50} ms, ${r.count} requests)`, ok: r.p95 <= (r.name === 'Sign in' ? 3000 : 1000) })),
  ];
  record('load', `Load test with ${USERS} students at the same time`, started, cases, {
    figures: [
      ['Students at the same time', USERS], ['Length', `${Math.round(seconds)} seconds`], ['Requests', total], ['Requests per second', (total / seconds).toFixed(1)], ['Errors', problems.length],
      ['Middle response time', `${at(all, 0.5)} ms`], ['95 of 100 requests within', `${at(all, 0.95)} ms`], ['99 of 100 requests within', `${at(all, 0.99)} ms`], ['Slowest request', `${at(all, 1)} ms`],
      ...(cpu === null ? [] : [['Processor time used by the API', `${cpu} seconds`], ['Most memory used by the API', `${memory} MB`]]),
      ['API processes', PROCESSES], ['Computer', `${cpus()[0].model.trim()}, ${cpus().length} threads, ${Math.round(totalmem() / 2 ** 30)} GB memory`],
    ],
    note: 'The students, the website, the API and the database all ran on this one computer. The internet connection of real students is not part of the result. Run it again on the real server before opening.',
  });
  cases.filter((c) => !c.ok).forEach((c) => console.log(`FAILED ${c.name}`));
  code = cases.every((c) => c.ok) ? 0 : 1;
} finally {
  await db.end().catch(() => {});
  await stack.stop();
}
process.exit(code);
