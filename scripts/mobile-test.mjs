// Tests the mobile app: types, the Android and iOS bundles, then every screen in a browser against a real API.
// The browser run uses the same screens and the same server calls as the phones. It cannot test the parts that
// only exist on a phone: the secure store, push messages, the camera, screenshot blocking and the video room.
import { spawnSync } from 'node:child_process';
import { createReadStream, existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { extname, join } from 'node:path';
import { record } from './record.mjs';
import { root, startStack } from './stack.mjs';

// With --screens, only the browser part runs, and what follows is given to Playwright. Such a run is not recorded.
const short = process.argv[2] === '--screens';
const app = join(root, 'apps/mobile');
const started = new Date();
const cases = [];
const run = (name, args, env = {}) => {
  console.log(name);
  const r = spawnSync(process.execPath, args, { cwd: app, encoding: 'utf8', env: { ...process.env, EXPO_NO_TELEMETRY: '1', CI: '1', ...env } });
  cases.push({ name, ok: r.status === 0 });
  if (r.status !== 0) console.error(`${r.stdout}\n${r.stderr}`.slice(-6000));
  return r.status === 0;
};
const expo = join(app, 'node_modules/expo/bin/cli');
run('Types are correct', [join(app, 'node_modules/typescript/bin/tsc'), '--noEmit']);
for (const platform of short ? [] : ['android', 'ios']) run(`The ${platform === 'ios' ? 'iOS' : 'Android'} bundle is built`, [expo, 'export', '--platform', platform, '--output-dir', `dist/${platform}`], { EXPO_PUBLIC_SERVER_URL: 'https://example.test' });
const web = run('The test build is made', [expo, 'export', '--platform', 'web', '--output-dir', 'dist/web'], { EXPO_PUBLIC_SERVER_URL: '' });

if (web) {
  const stack = await startStack({ api: 4200, web: 0 });
  const dist = join(app, 'dist/web');
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.json': 'application/json', '.ico': 'image/x-icon' };
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path.startsWith('/api/')) {
      const to = request({ host: '127.0.0.1', port: 4200, path: req.url, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
      to.on('error', () => res.destroy());
      req.pipe(to);
      return;
    }
    const wanted = join(dist, path);
    const file = wanted.startsWith(dist) && existsSync(wanted) && statSync(wanted).isFile() ? wanted : join(dist, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(3200, '127.0.0.1', r));
  try {
    const { spawn } = await import('node:child_process');
    await new Promise((done) => spawn(process.execPath, [join(root, 'node_modules/@playwright/test/cli.js'), 'test', '-c', 'e2e/mobile/playwright.config.ts', ...(short ? process.argv.slice(3) : [])], { cwd: root, stdio: 'inherit', env: { ...stack.env, DEMO_PASSWORD: stack.password } }).once('exit', done));
    const report = join(root, 'test-results/browser/mobile.json');
    const walk = (s) => { s.specs?.forEach((x) => cases.push({ name: x.title, ok: x.ok })); s.suites?.forEach(walk); };
    JSON.parse(readFileSync(report, 'utf8')).suites.forEach(walk);
  } finally {
    server.close();
    server.closeAllConnections();
    await stack.stop();
  }
}
rmSync(join(app, 'dist'), { recursive: true, force: true });
if (!short) record('mobile', 'Mobile app', started, cases, { note: 'The app was bundled for Android and iOS, and its screens were tested in a browser against the real API. It has not been installed on a phone yet.' });
process.exit(cases.every((c) => c.ok) ? 0 : 1);
