// Starts everything on this computer and opens the website. "Start LearnHub.cmd" runs it. Closing the window stops it.
import { execFileSync, spawn } from 'node:child_process';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
process.loadEnvFile(join(root, '.env'));
const site = process.env.WEB_ORIGIN ?? 'http://localhost:3000';
const health = `http://127.0.0.1:${process.env.API_PORT ?? 4000}/api/system/health`;
const up = (address) => fetch(address).then((r) => r.ok, () => false);
const wait = async (address) => {
  for (let i = 0; i < 240; i++) { if (await up(address)) return; await new Promise((r) => setTimeout(r, 500)); }
  throw new Error(`${address} did not start`);
};
const launch = (args, cwd) => spawn(process.execPath, args, { cwd, stdio: 'inherit', env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' } });

execFileSync(process.execPath, [join(root, 'scripts/db.mjs'), 'start'], { stdio: 'inherit' });
if (!(await up(health))) {
  // After an update, the database may need new tables before the server can start.
  execFileSync(process.execPath, [join(root, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy'], { cwd: join(root, 'apps/api'), stdio: 'inherit' });
  launch(['dist/app.js'], join(root, 'apps/api'));
}
await wait(health);
if (!(await up(`${site}/login`))) launch([join(root, 'node_modules/next/dist/bin/next'), 'start', '-p', new URL(site).port || '3000'], join(root, 'apps/web'));
await wait(`${site}/login`);
console.log(`\nLearnHub is running at ${site}. Keep this window open while you use it.\n`);
if (process.platform === 'win32' && !process.argv.includes('--no-browser')) spawn('explorer.exe', [`${site}/login`]);
