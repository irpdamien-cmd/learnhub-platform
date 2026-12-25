// Opens the mobile app in a browser on this computer, on the same database as the website.
// Start the website first (node scripts/start.mjs). Then: node scripts/app-browser.mjs [--build]
// The app is served at http://localhost:8082. Its server calls go to the API, and its links to the website.
import { spawnSync } from 'node:child_process';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { extname, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
process.loadEnvFile(join(root, '.env'));
const dist = join(root, 'apps/mobile/dist/browser');
const api = Number(process.env.API_PORT ?? 4000);
const site = new URL(process.env.WEB_ORIGIN ?? 'http://localhost:3000');
const port = 8082;

if (process.argv.includes('--build') || !existsSync(join(dist, 'index.html'))) {
  console.log('Building the app for the browser...');
  const r = spawnSync(process.execPath, [join(root, 'apps/mobile/node_modules/expo/bin/cli'), 'export', '--platform', 'web', '--output-dir', 'dist/browser'], { cwd: join(root, 'apps/mobile'), stdio: 'inherit', env: { ...process.env, EXPO_PUBLIC_SERVER_URL: '', EXPO_NO_TELEMETRY: '1', CI: '1' } });
  if (r.status !== 0) process.exit(1);
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.json': 'application/json', '.ico': 'image/x-icon' };
const WEBSITE = /^\/(portal|templates|login|register|forgot|_next)(\/|$)/;
const pass = (req, res, host, to) => {
  const out = request({ host, port: to, path: req.url, method: req.method, headers: { ...req.headers, host: `${host}:${to}` } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  out.on('error', () => { res.writeHead(502); res.end('LearnHub is not running. Start it first.'); });
  req.pipe(out);
};
createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path.startsWith('/api/')) return pass(req, res, '127.0.0.1', api);
  if (WEBSITE.test(path)) { res.writeHead(302, { location: `${site.origin}${req.url}` }); return res.end(); }
  const wanted = join(dist, path);
  const file = wanted.startsWith(dist) && existsSync(wanted) && statSync(wanted).isFile() ? wanted : join(dist, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
}).listen(port, '127.0.0.1', () => console.log(`\nThe LearnHub app is open at http://localhost:${port}. Keep this window open while you use it.\n`));
