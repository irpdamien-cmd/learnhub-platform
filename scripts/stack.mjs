// Starts a complete, separate copy of LearnHub with invented data, and removes it afterwards.
// Browser and load tests use it, so they never touch the development or production data.
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createWriteStream, mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import pg from 'pg';

export const root = resolve(import.meta.dirname, '..');

async function sql(href, statement) {
  const client = new pg.Client({ connectionString: href });
  await client.connect();
  await client.query(statement).finally(() => client.end());
}
async function ready(address, seconds = 60) {
  for (let i = 0; i < seconds * 4; i++) {
    if (await fetch(address).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`${address} did not start`);
}

export async function startStack({ api = 4100, web = 3100, build = true, processes = 1 } = {}) {
  process.loadEnvFile(join(root, '.env'));
  const maintenance = process.env.DATABASE_URL;
  const url = new URL(maintenance);
  if (url.hostname !== '127.0.0.1') throw new Error('Tests run only against a local database');
  const database = `learnhub_stack_${Date.now()}`;
  url.pathname = `/${database}`;
  const folder = `.data/${database}`;
  const password = `Demo-${randomBytes(9).toString('hex')}`;
  const env = {
    ...process.env, APP_ENV: 'demo', DATABASE_URL: url.href, API_PORT: String(api), API_PROCESSES: String(processes), WEB_ORIGIN: `http://localhost:${web}`, API_ORIGIN: `http://127.0.0.1:${api}`,
    STORAGE_DRIVER: 'local', STORAGE_DIR: `${folder}/files`, MAIL_DRIVER: 'capture', MAIL_DIR: `${folder}/mail`, RUN_WORKER: 'true', NEXT_DIST_DIR: '.next-stack', NEXT_TELEMETRY_DISABLED: '1', NODE_ENV: 'production',
  };
  const apiDir = join(root, 'apps/api');
  const webDir = join(root, 'apps/web');
  const children = [];
  const launch = (args, cwd, name) => {
    const log = createWriteStream(join(root, folder, `${name}.log`));
    const child = spawn(process.execPath, args, { cwd, env, windowsHide: true });
    child.stdout.pipe(log);
    child.stderr.pipe(log);
    children.push(child);
    return child;
  };
  const stop = async () => {
    await Promise.all(children.map((c) => new Promise((done) => { if (c.exitCode !== null || c.signalCode !== null) return done(); c.once('exit', done); c.kill(); })));
    await sql(maintenance, `DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
    rmSync(join(root, folder), { recursive: true, force: true });
  };
  mkdirSync(join(root, folder), { recursive: true });
  try {
    await sql(maintenance, `CREATE DATABASE ${database}`);
    execFileSync(process.execPath, [join(root, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy'], { cwd: apiDir, env, stdio: 'pipe' });
    execFileSync(process.execPath, ['dist/seed.js', 'catalogue'], { cwd: apiDir, env, stdio: 'pipe' });
    execFileSync(process.execPath, ['dist/seed.js', 'demo', password], { cwd: apiDir, env, stdio: 'pipe' });
    const apiProcess = launch(['dist/app.js'], apiDir, 'api');
    await ready(`http://127.0.0.1:${api}/api/system/health`);
    if (web) {
      const next = join(root, 'node_modules/next/dist/bin/next');
      if (build) execFileSync(process.execPath, [next, 'build'], { cwd: webDir, env, stdio: 'pipe' });
      launch([next, 'start', '-p', String(web)], webDir, 'web');
      await ready(`http://localhost:${web}/`);
    }
    return { env, password, folder: join(root, folder), apiPid: apiProcess.pid, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}
