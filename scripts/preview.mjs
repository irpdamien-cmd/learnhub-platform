// Makes a click-through preview from pictures of the working system with invented data: node scripts/preview.mjs [app]
// The result is in .data/preview: open website.html or app.html there. They work without the server.
import { spawnSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { extname, join } from 'node:path';
import { chromium, devices } from '@playwright/test';
import pg from 'pg';
import { PAGES } from '../e2e/helpers.ts';
import { writePages } from './preview-pages.mjs';
import { root, startStack } from './stack.mjs';

const out = join(root, '.data/preview');
const onlyApp = process.argv[2] === 'app';
if (!onlyApp) rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const SITE = ['', 'courses', 'how-to-enrol', 'learning', 'about', 'contact', 'privacy', 'login', 'register'];
const save = (group, screens) => { writeFileSync(join(out, `${group}.js`), `(window.screens ??= {}).${group} = ${JSON.stringify(screens)};\n`); console.log(group, screens.length); };
const picture = async (page, fullPage) => `data:image/jpeg;base64,${(await page.screenshot({ type: 'jpeg', quality: 78, fullPage })).toString('base64')}`;

// The app in its browser build, which has the same screens as the phones.
const app = join(root, 'apps/mobile');
const dist = join(app, 'dist/web');
const built = spawnSync(process.execPath, [join(app, 'node_modules/expo/bin/cli'), 'export', '--platform', 'web', '--output-dir', 'dist/web'], { cwd: app, encoding: 'utf8', env: { ...process.env, EXPO_NO_TELEMETRY: '1', CI: '1', EXPO_PUBLIC_SERVER_URL: '' } });
if (built.status !== 0) throw new Error(built.stderr);

const stack = await startStack({ api: 4600, web: onlyApp ? 0 : 3600 });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.json': 'application/json' };
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path.startsWith('/api/')) {
    const to = request({ host: '127.0.0.1', port: 4600, path: req.url, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    to.on('error', () => res.destroy());
    req.pipe(to);
    return;
  }
  const wanted = join(dist, path);
  const file = wanted.startsWith(dist) && existsSync(wanted) && statSync(wanted).isFile() ? wanted : join(dist, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(3601, '127.0.0.1', r));
const db = new pg.Client({ connectionString: stack.env.DATABASE_URL });
await db.connect();
for (let i = 0; i < 300 && (await db.query(`SELECT 1 FROM "MaterialVersion" WHERE "videoState" IN ('QUEUED', 'PROCESSING')`)).rowCount; i++) await new Promise((r) => setTimeout(r, 1000));
await db.end();
const browser = await chromium.launch({ channel: 'msedge' });
try {
  const sizes = { wide: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.25 }, small: { viewport: { width: 390, height: 780 }, deviceScaleFactor: 1.75, hasTouch: true } };
  for (const [group, paths] of onlyApp ? [] : Object.entries({ SITE, ...PAGES })) {
    const screens = paths.map((path) => ({ path }));
    for (const [size, use] of Object.entries(sizes)) {
      const context = await browser.newContext({ ...use, baseURL: 'http://localhost:3600', colorScheme: 'light', reducedMotion: 'reduce' });
      const page = await context.newPage();
      if (group !== 'SITE') {
        const r = await page.request.post('/api/auth/demo', { data: { role: group }, headers: { 'x-learnhub': '1' } });
        if (!r.ok()) throw new Error(await r.text());
      }
      for (const s of screens) {
        await page.goto(group === 'SITE' ? `/${s.path}` : `/portal/${s.path}`);
        await page.locator('h1').first().waitFor();
        await page.getByText('Loading…').first().waitFor({ state: 'detached' });
        await page.waitForLoadState('networkidle');
        // The administrator's page opens on approvals. The picture shows where lessons are added.
        if (group === 'MAIN_ADMIN' && s.path === 'materials') {
          await page.getByRole('button', { name: 'Add lessons' }).click();
          await page.getByLabel('Subject').selectOption({ label: 'Mathematics' });
          await page.getByRole('region', { name: 'Chapter 1' }).locator('.panel').first().waitFor();
        }
        s.title ??= s.path === '' ? 'Home' : (await page.locator('h1').first().innerText()).trim();
        const image = await picture(page, true);
        // Where each link sits on the picture, in parts of its width and height.
        const links = await page.evaluate(() => {
          const w = document.documentElement.scrollWidth;
          const h = document.documentElement.scrollHeight;
          const roles = { 'Main Administrator': 'MAIN_ADMIN', 'Head of School': 'HEAD_OF_SCHOOL', Accountant: 'ACCOUNTANT', 'Student Affairs': 'STUDENT_AFFAIRS', Teacher: 'TEACHER', Student: 'STUDENT' };
          return [...document.querySelectorAll('a[href], main button')].flatMap((e) => {
            const b = e.getBoundingClientRect();
            const name = e.innerText.trim().replace(/\s+/g, ' ');
            const key = Object.keys(roles).find((r) => name === r || name.startsWith(`${r} `));
            const to = e.tagName === 'A' ? new URL(e.href).pathname : location.pathname === '/login' && key ? `/portal/@${roles[key]}` : null;
            if (!to || b.width < 4 || b.height < 4 || !e.checkVisibility({ visibilityProperty: true })) return [];
            return [{ to, name: name || e.getAttribute('aria-label') || to, box: [(b.left + scrollX) / w, (b.top + scrollY) / h, b.width / w, b.height / h].map((n) => Math.round(n * 1e4) / 1e4) }];
          });
        });
        s[size] = { image, links };
      }
      await context.close();
    }
    save(group, screens);
  }

  const context = await browser.newContext({ ...devices['Pixel 7'], deviceScaleFactor: 2, baseURL: 'http://127.0.0.1:3601', colorScheme: 'light', reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.on('dialog', (d) => void d.accept());
  const screens = [];
  const TABS = { Home: 'home', Lessons: 'lessons', Tests: 'tests', Timetable: 'timetable', More: 'more' };
  const shot = async (path, title, more = {}) => {
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {}); // a playing video never goes quiet
    await page.waitForTimeout(700);
    const size = page.viewportSize();
    const links = [];
    const add = async (locator, to) => {
      for (const e of await locator.all()) {
        const b = (await e.isVisible()) && (await e.boundingBox());
        if (b) links.push({ to, name: (await e.getAttribute('aria-label')) ?? (await e.innerText()).trim(), box: [b.x / size.width, b.y / size.height, b.width / size.width, b.height / size.height].map((n) => Math.round(n * 1e4) / 1e4) });
      }
    };
    for (const [name, to] of Object.entries(TABS)) await add(page.getByRole('tab', { name }), to);
    for (const [to, locator] of Object.entries(more)) await add(locator, to);
    screens.push({ path, title, small: { image: await picture(page, false), links } });
  };
  const button = (name) => page.getByRole('button', { name });
  const tab = (name) => page.getByRole('tab', { name }).click();
  await page.goto('/');
  await page.getByLabel('Email').fill('student@demo.learnhub.test');
  await page.getByLabel('Password', { exact: true }).fill(stack.password);
  await shot('login', 'Sign in', { home: button('Sign in') });
  await button('Sign in').click();
  await page.getByText('Next classes').waitFor();
  await shot('home', 'Home');
  await tab('Lessons');
  const notes = page.getByRole('link', { name: /Arithmetic sequences/ });
  const video = page.getByRole('link', { name: /Sample video/ }).last();
  await notes.first().waitFor();
  await shot('lessons', 'Lessons', { notes, video });
  await notes.first().click();
  await page.frameLocator('iframe').locator('canvas').first().waitFor();
  await page.waitForTimeout(1500);
  await shot('notes', 'Reading notes', { lessons: page.getByRole('button', { name: /back/i }) });
  await page.goBack();
  await video.click();
  await page.locator('video').waitFor();
  await page.waitForTimeout(2500);
  await shot('video', 'Video lesson', { lessons: page.getByRole('button', { name: /back/i }) });
  await page.goBack();
  await page.getByRole('link', { name: /A film from YouTube/ }).last().click();
  await page.locator('iframe[src*="youtube"]').waitFor();
  await page.waitForTimeout(6000);
  await shot('youtube', 'Video lesson from YouTube', { lessons: page.getByRole('button', { name: /back/i }) });
  await page.goBack();
  await tab('Tests');
  await button('Start').first().waitFor();
  await shot('tests', 'Tests', { exam: button('Start').first() });
  await button('Start').first().click();
  await page.getByText(/Answers saved/).waitFor();
  await page.getByRole('radio', { name: '39', exact: true }).click();
  await shot('exam', 'Answering a test');
  const essay = page.getByText('Explain how you can tell');
  const long = await essay.count();
  await page.getByLabel('Answer to question 2').fill(long ? 'The difference is always the same.' : '210');
  if (!long) { await page.getByRole('radio', { name: 'True' }).click(); await page.getByLabel('Answer to question 4').fill('2'); }
  await page.waitForTimeout(3000);
  await button('Send my answers').click();
  await page.getByText(/You passed|A teacher is marking/).first().waitFor();
  await shot('result', 'Result of the test');
  for (let i = 0; i < 4 && !(await page.getByRole('tab', { name: 'Timetable' }).isVisible().catch(() => false)); i++) { await page.goBack(); await page.waitForTimeout(600); }
  await tab('Timetable');
  await button('After').click();
  await page.getByText('Demo Teacher One').first().waitFor();
  await shot('timetable', 'Timetable');
  await tab('More');
  await button('My fees').waitFor();
  await shot('more', 'More', { sessions: button(/^Personal sessions/), fees: button('My fees'), reports: button('Reports and attendance'), messages: button(/^Messages/), papers: button('My papers'), account: button('My account'), login: button('Sign out') });
  for (const [path, title, name, text] of [['sessions', 'Personal sessions', /^Personal sessions/, 'Waiting for the teacher'], ['fees', 'My fees', 'My fees', 'The name you must see'], ['reports', 'Reports and attendance', 'Reports and attendance', 'Attendance'], ['papers', 'My papers', 'My papers', 'Registration form'], ['messages', 'Messages', /^Messages/, /New|You have no messages/], ['account', 'My account', 'My account', 'This phone']]) {
    await button(name).click();
    await page.getByText(text).filter({ visible: true }).first().waitFor();
    await shot(path, title, { more: page.getByRole('button', { name: /back/i }), ...(path === 'sessions' ? { book: button('Book a session') } : {}) });
    if (path === 'sessions') {
      await button('Book a session').click();
      await page.getByLabel('Subject').selectOption({ index: 1 });
      await page.getByLabel('Day').selectOption({ index: 1 });
      await page.getByLabel(/^Starts at/).selectOption({ index: 1 });
      await shot('book', 'Book a session', { sessions: page.getByRole('button', { name: /back/i }) });
      await page.goBack();
    }
    await page.goBack();
    await button('My fees').waitFor();
  }
  await button('Sign out').click();
  await page.getByLabel('Email').fill('teacher@demo.learnhub.test');
  await page.getByLabel('Password', { exact: true }).fill(stack.password);
  await button('Sign in').click();
  await button('Admit').first().waitFor();
  await shot('teacher', 'Teacher: personal sessions');
  await tab('Timetable');
  await page.getByText(/^Week of/).waitFor();
  await shot('teacher-timetable', 'Teacher: timetable');
  // The menu of these two pages leads to the teacher's pages, not to the student's.
  const { width, height } = page.viewportSize();
  const teacher = screens.filter((s) => s.path.startsWith('teacher'));
  for (const s of teacher) s.small.links = [];
  for (const [name, to] of [['Sessions', 'teacher'], ['Timetable', 'teacher-timetable']]) {
    const b = await page.getByRole('tab', { name }).boundingBox();
    for (const s of teacher) s.small.links.push({ to, name, box: [b.x / width, b.y / height, b.width / width, b.height / height] });
  }
  save('APP', screens);
  writePages(out);
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
  await stack.stop();
  rmSync(join(app, 'dist'), { recursive: true, force: true });
}
console.log(out);
