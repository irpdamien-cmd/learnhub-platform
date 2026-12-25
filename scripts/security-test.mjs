// Security checks against a fresh local copy of LearnHub: node scripts/security-test.mjs
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { record } from './record.mjs';
import { root, startStack } from './stack.mjs';

const started = new Date();
const cases = [];
const check = (name, ok, why = '') => { cases.push({ name, ok: !!ok }); if (!ok) console.log(`FAILED ${name} ${why}`); };
const figures = [];

// ── The code and its packages ──
const npm = join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
for (const [name, dir] of [['website and API', root], ['mobile app', join(root, 'apps/mobile')]]) {
  const out = spawnSync(process.execPath, [npm, 'audit', '--json'], { cwd: dir, encoding: 'utf8', maxBuffer: 1e8 });
  const v = JSON.parse(out.stdout).metadata?.vulnerabilities;
  check(`No known serious weakness in the packages of the ${name}`, v && v.high + v.critical === 0, JSON.stringify(v));
  if (v) figures.push([`Known package weaknesses, ${name}`, `${v.critical} critical, ${v.high} high, ${v.moderate} moderate, ${v.low} low`]);
}
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1e8 });
const tracked = git('ls-files').split('\n').filter(Boolean);
check('No settings file with secrets is in version control', !tracked.some((f) => /(^|\/)\.env($|\.(?!example))/.test(f)));
const SECRET = /-----BEGIN [A-Z ]*PRIVATE KEY|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30}|xox[bap]-[0-9A-Za-z-]{10}|sk_live_[0-9A-Za-z]{10}|APP_SECRET=[0-9a-f]{64}|postgres(ql)?:\/\/[^:\s'"`]+:[^@\s'"`$]{12,}@/;
const leaked = git('log', '-p', '--all', '--no-color', '--no-textconv', '--', '.', ':!*package-lock.json', ':!*.html').split('\n').filter((l) => l.startsWith('+') && SECRET.test(l) && !/change-me|example/i.test(l));
check('No secret is found in any version of the code', leaked.length === 0, `${leaked.length} lines`);

const stack = await startStack({ api: 4300, web: 3300 });
const API = 'http://127.0.0.1:4300/api';
const WEB = 'http://localhost:3300';
const ask = async (method, path, { token, cookie, body, headers = {}, plain } = {}) => {
  const res = await fetch(path.startsWith('http') ? path : `${API}${path}`, {
    method, redirect: 'manual', headers: { ...(plain ? {} : { 'x-learnhub': '1' }), ...(token ? { authorization: `Bearer ${token}` } : {}), ...(cookie ? { cookie } : {}), ...(body !== undefined && !(body instanceof FormData) ? { 'content-type': 'application/json' } : {}), ...headers },
    ...(body === undefined ? {} : { body: body instanceof FormData ? body : typeof body === 'string' ? body : JSON.stringify(body) }),
  });
  const text = await res.text();
  let data = text;
  try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, text, headers: res.headers };
};
let production;
try {
  // ── Who may call what, taken from the code so a new route cannot be forgotten ──
  const { DEFAULTS } = await import('../apps/api/dist/permissions.js');
  const src = join(root, 'apps/api/src');
  const routes = [];
  for (const file of readdirSync(src).filter((f) => f.endsWith('.ts'))) {
    let base = null;
    for (const line of readFileSync(join(src, file), 'utf8').split('\n')) {
      const c = /^@Controller\('([^']*)'\)/.exec(line.trim());
      if (c) base = c[1];
      const r = /@(Get|Post|Put|Patch|Delete)\((?:'([^']*)')?\)/.exec(line);
      if (base !== null && r && line.trim().startsWith('@')) {
        const need = /@Need\(([^)]*)\)/.exec(line);
        routes.push({ method: r[1].toUpperCase(), path: `/${base}${r[2] ? `/${r[2]}` : ''}`, open: line.includes('@Public()'), need: need ? need[1].split(',').map((s) => s.trim().replace(/'/g, '')) : null });
      }
    }
  }
  const real = (p) => p.replace(/:\w+/g, '00000000-0000-4000-8000-000000000000');
  const closed = routes.filter((r) => !r.open);
  const loose = [];
  for (const r of closed) { const a = await ask(r.method, real(r.path), r.method === 'GET' ? {} : { body: {} }); if (a.status !== 401) loose.push(`${r.method} ${r.path} ${a.status}`); }
  check(`All ${closed.length} private routes refuse a visitor who is not signed in`, loose.length === 0 && closed.length > 90, loose.join(', '));
  const open = routes.filter((r) => r.open).map((r) => r.path).sort();
  const EXPECTED = ['/auth/demo', '/auth/forgot', '/auth/login', '/auth/register', '/auth/reset', '/auth/verify', '/media/:version/:user/:expires/:signature/:file', '/public/contact', '/public/site', '/system/health'];
  check('Only the intended routes are open to everyone', JSON.stringify(open) === JSON.stringify(EXPECTED), open.join(', '));

  const roles = {};
  for (const role of Object.keys(DEFAULTS)) {
    const r = await ask('POST', '/auth/demo', { body: { role } });
    const set = r.headers.get('set-cookie') ?? '';
    roles[role] = set.split(';')[0];
    if (role === 'STUDENT') check('The sign-in cookie cannot be read by scripts or sent from other sites', /HttpOnly/i.test(set) && /SameSite=Lax/i.test(set));
  }
  let tried = 0;
  for (const [role, cookie] of Object.entries(roles)) {
    const refused = routes.filter((r) => r.need && !r.need.some((p) => DEFAULTS[role].includes(p)));
    const wrong = [];
    for (const r of refused) { tried++; const a = await ask(r.method, real(r.path), { cookie, ...(r.method === 'GET' ? {} : { body: {} }) }); if (a.status !== 403 || a.data.message !== 'Your account is not allowed to do this') wrong.push(`${r.method} ${r.path} ${a.status}`); }
    check(`${role.toLowerCase().replaceAll('_', ' ')}: all ${refused.length} routes outside this role are refused`, wrong.length === 0 && refused.length > 0, wrong.join(', '));
  }
  figures.push(['Routes checked without sign-in', closed.length], ['Role and route pairs refused', tried]);

  // ── Requests forged by another website ──
  const forged = await ask('POST', '/notifications/read', { cookie: roles.STUDENT, body: {}, plain: true });
  check('A request forged by another website is refused', forged.status === 403 && forged.data.message === 'Missing request header');
  const cors = await ask('GET', '/auth/me', { cookie: roles.STUDENT, headers: { origin: 'https://evil.example' } });
  check('Other websites cannot read answers', !cors.headers.get('access-control-allow-origin'));

  // ── Passwords ──
  const unknown = await ask('POST', '/auth/login', { body: { email: 'nobody@demo.learnhub.test', password: 'Wrong-password-1' } });
  const known = await ask('POST', '/auth/login', { body: { email: 'student02@demo.learnhub.test', password: 'Wrong-password-1' } });
  check('The sign-in answer does not reveal which emails have an account', unknown.status === 401 && unknown.text === known.text);
  let last;
  for (let i = 0; i < 8; i++) last = await ask('POST', '/auth/login', { body: { email: 'student02@demo.learnhub.test', password: 'Wrong-password-1' } });
  const locked = await ask('POST', '/auth/login', { body: { email: 'student02@demo.learnhub.test', password: stack.password } });
  check('Guessing a password locks the account for a while', last.status === 429 && locked.status === 429, `${last.status} ${locked.status}`);
  const forgot = [];
  for (let i = 0; i < 11; i++) forgot.push((await ask('POST', '/auth/forgot', { body: { email: 'nobody@demo.learnhub.test' } })).status);
  check('Password emails cannot be requested without limit', forgot[0] === 202 && forgot.at(-1) === 429);
  const weak = await ask('POST', '/auth/register', { body: { email: 'weak@demo.learnhub.test', fullName: 'Weak', password: 'learnhub123' } });
  check('An easy password is refused', weak.status === 400);
  const staff = (await ask('POST', '/auth/login', { body: { email: 'accountant@demo.learnhub.test', password: stack.password, client: 'mobile' } })).data.token;
  const before = await ask('GET', '/finance/students', { token: staff });
  check('Staff who handle money or records need a second sign-in step', before.status === 403 && before.data.code === 'MFA_SETUP');

  // ── Hostile input ──
  const admin = { cookie: roles.MAIN_ADMIN };
  const bad = ["' OR 1=1 --", '<script>alert(1)</script>', '%00', '../../etc/passwd', '🙂'.repeat(50), '\\'];
  const lists = ['/students?q=', '/admin/users?q=', '/applications?q=', '/finance/students?q=', '/admin/audit?action=', '/applications?status=', '/students?schoolId='];
  const broke = [];
  for (const l of lists) for (const b of bad) { const a = await ask('GET', l + encodeURIComponent(b), admin); if (a.status >= 500) broke.push(`${l}${b} ${a.status}`); }
  check(`Hostile text in ${lists.length} searches causes no failure`, broke.length === 0, broke.join(', '));
  const before2 = (await ask('GET', '/students', admin)).data;
  const inject = await ask('GET', `/students?q=${encodeURIComponent("zzzz' OR '1'='1")}`, admin);
  const count = (x) => (Array.isArray(x) ? x : (x.items ?? x.rows ?? [])).length;
  check('Database code typed in a search is treated as text', count(before2) > 0 && count(inject.data) === 0, `${count(before2)} ${count(inject.data)}`);
  const broken = await ask('POST', '/auth/login', { body: '{"email":' });
  check('A broken request gets a plain answer without program details', broken.status === 400 && !/at |node_modules|\\/.test(broken.text), broken.text);
  const large = await ask('POST', '/auth/login', { body: { email: 'a', password: 'x'.repeat(2_000_000) } });
  check('A very large request is refused', large.status === 413);
  const polluted = await ask('PATCH', '/application', { cookie: roles.STUDENT, body: '{"__proto__":{"role":"MAIN_ADMIN"},"status":"APPROVED","role":"MAIN_ADMIN"}' });
  check('Extra fields cannot change a role or a status', polluted.status >= 400 && polluted.status < 500 && (await ask('GET', '/auth/me', { cookie: roles.STUDENT })).data.role === 'STUDENT', String(polluted.status));

  // ── Files and video ──
  const form = (name, bytes) => { const f = new FormData(); for (const [k, v] of Object.entries({ amount: '1000', channel: 'MOMO', reference: `SEC${Date.now()}`, paidAt: new Date().toISOString().slice(0, 10) })) f.append(k, v); f.append('file', new Blob([bytes]), name); return f; };
  const exe = await ask('POST', '/finance/claims', { cookie: roles.STUDENT, body: form('receipt.pdf', Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200)])) });
  check('A program renamed as a PDF is refused', exe.status === 400, exe.text);
  const page = await ask('POST', '/finance/claims', { cookie: roles.STUDENT, body: form('receipt.png', Buffer.from('<html><script>alert(1)</script></html>')) });
  check('A web page renamed as a picture is refused', page.status === 400, page.text);
  const lessons = (await ask('GET', '/library', { cookie: roles.STUDENT })).data;
  const video = lessons.find((l) => l.kind === 'VIDEO');
  for (let i = 0; i < 120; i++) { const s = (await ask('GET', '/system/status', admin)).data; if (s.video?.READY) break; await new Promise((r) => setTimeout(r, 1000)); }
  const link = (await ask('GET', `/library/${video.id}/open`, { cookie: roles.STUDENT })).data.url;
  const at = (u) => ask('GET', `http://127.0.0.1:4300${u}`);
  const parts = link.split('/');
  const change = (i, f) => parts.map((p, n) => (n === i ? f(p) : p)).join('/');
  check('A video link works for the student who opened it', (await at(link)).status === 200);
  check('A video link with a later end date is refused', (await at(change(5, (e) => String(Number(e) + 9999)))).status === 403);
  check('A video link changed to another user is refused', (await at(change(4, () => '00000000-0000-4000-8000-000000000000'))).status === 403);
  check('A video link changed to another file is refused', [403, 404].includes((await at(change(7, () => '..%2F..%2F..%2Fvideo-source'))).status));
  check('A video cannot be downloaded as a file', (await ask('GET', `/library/${video.id}/file?download=1`, { cookie: roles.STUDENT })).status === 403);

  // ── Pages sent to the browser ──
  const home = await ask('GET', `${WEB}/`);
  const policy = home.headers.get('content-security-policy') ?? '';
  const nonce = (p) => /'nonce-([^']+)'/.exec(p)?.[1];
  check('Pages only run scripts that LearnHub sent', /script-src[^;]*'nonce-/.test(policy) && !/script-src[^;]*'unsafe-inline'/.test(policy) && !/unsafe-eval/.test(policy) && /object-src 'none'/.test(policy) && /base-uri 'self'/.test(policy));
  check('The script key changes with every page', nonce(policy) !== nonce((await ask('GET', `${WEB}/`)).headers.get('content-security-policy') ?? ''));
  check('Pages cannot be placed inside another website', /frame-ancestors 'self'/.test(policy));
  check('Browsers are told to use a safe connection and not to guess file types', home.headers.get('strict-transport-security') && home.headers.get('x-content-type-options') === 'nosniff' && home.headers.get('referrer-policy'));
  check('The software in use is not announced', !home.headers.get('x-powered-by') && !(await ask('GET', '/system/health')).headers.get('x-powered-by'));
  check('Personal answers are never stored by browsers or networks in between', (await ask('GET', '/auth/me', { cookie: roles.STUDENT })).headers.get('cache-control') === 'no-store');
  const bundle = readdirSync(join(root, 'apps/web/.next-stack/static'), { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && /\.(js|css|map)$/.test(f.name)).map((f) => readFileSync(join(f.parentPath, f.name), 'utf8')).join('\n');
  check('No secret and no source map is in the files sent to browsers', bundle.length > 1000 && !bundle.includes(stack.env.APP_SECRET) && !bundle.includes('postgres') && !/sourceMappingURL=\S+\.map/.test(bundle));

  // ── The rules that only apply on the real server ──
  production = spawn(process.execPath, ['dist/app.js'], { cwd: join(root, 'apps/api'), windowsHide: true, stdio: 'ignore', env: { ...stack.env, APP_ENV: 'production', API_PORT: '4301', WEB_ORIGIN: 'https://example.test', MAIL_DRIVER: 'smtp', SMTP_URL: 'smtp://127.0.0.1:1', RUN_WORKER: 'false' } });
  for (let i = 0; i < 100; i++) { if (await fetch('http://127.0.0.1:4301/api/system/health').then((r) => r.ok, () => false)) break; await new Promise((r) => setTimeout(r, 200)); }
  check('The demo role switcher does not exist on a production server', (await ask('POST', 'http://127.0.0.1:4301/api/auth/demo', { body: { role: 'MAIN_ADMIN' } })).status === 404);
  const live = await ask('POST', 'http://127.0.0.1:4301/api/auth/login', { body: { email: 'student@demo.learnhub.test', password: stack.password } });
  check('On a production server the sign-in cookie only travels on a safe connection', /^__Host-/.test(live.headers.get('set-cookie') ?? '') && /Secure/i.test(live.headers.get('set-cookie') ?? ''));
  const seed = spawnSync(process.execPath, ['dist/seed.js', 'demo'], { cwd: join(root, 'apps/api'), encoding: 'utf8', env: { ...stack.env, APP_ENV: 'production', WEB_ORIGIN: 'https://example.test', MAIL_DRIVER: 'smtp', SMTP_URL: 'smtp://127.0.0.1:1' } });
  check('Demo accounts cannot be loaded on a production server', seed.status !== 0);
} finally {
  production?.kill();
  await stack.stop();
}
record('security', 'Security checks', started, cases, { figures, note: 'Automatic checks on a local copy. Access between schools and between students is tested in the backend tests. An independent penetration test is still recommended before real student data is used.' });
console.log(`${cases.filter((c) => c.ok).length} of ${cases.length} passed`);
process.exit(cases.every((c) => c.ok) ? 0 : 1);
