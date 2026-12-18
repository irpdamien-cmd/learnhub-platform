// Local PostgreSQL for development: node scripts/db.mjs start | stop | status
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import pg from 'pg';

const root = resolve(import.meta.dirname, '..');
process.loadEnvFile(join(root, '.env'));
const url = new URL(process.env.DATABASE_URL);
if (url.hostname !== '127.0.0.1') throw new Error('This script only manages the local development database');
const platform = { win32: 'windows', darwin: 'darwin', linux: 'linux' }[process.platform];
const bin = join(root, 'node_modules', '@embedded-postgres', `${platform}-${process.arch}`, 'native', 'bin');
const data = join(root, '.data', 'postgres');
const exe = (name) => join(bin, process.platform === 'win32' ? `${name}.exe` : name);
// Output is ignored because the server would otherwise hold this script's pipe open.
const run = (name, args, stdio = 'ignore') => spawnSync(exe(name), args, { stdio }).status;
const running = () => existsSync(data) && run('pg_ctl', ['status', '-D', data]) === 0;

async function start() {
  if (!existsSync(join(data, 'PG_VERSION'))) {
    mkdirSync(data, { recursive: true });
    const pw = join(root, '.data', 'pw.tmp');
    writeFileSync(pw, decodeURIComponent(url.password), { mode: 0o600 });
    const status = run('initdb', ['-D', data, '-U', url.username, '--pwfile', pw, '-A', 'scram-sha-256', '-E', 'UTF8', '--locale=C'], 'inherit');
    rmSync(pw);
    if (status !== 0) throw new Error('initdb failed');
  }
  if (!running()) {
    const status = run('pg_ctl', ['start', '-w', '-D', data, '-l', join(root, '.data', 'postgres.log'), '-o', `-p ${url.port} -h 127.0.0.1 -c max_connections=100`]);
    if (status !== 0) throw new Error('PostgreSQL did not start; see .data/postgres.log');
  }
  const admin = new URL(url);
  admin.pathname = '/postgres';
  const client = new pg.Client({ connectionString: admin.href });
  await client.connect();
  for (const name of [url.pathname.slice(1), `${url.pathname.slice(1)}_test`]) {
    const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (!rowCount) await client.query(`CREATE DATABASE ${client.escapeIdentifier(name)}`);
  }
  await client.end();
  console.log(`PostgreSQL is running on port ${url.port}`);
}

const command = process.argv[2];
if (command === 'start') await start();
else if (command === 'stop') run('pg_ctl', ['stop', '-m', 'fast', '-D', data]);
else console.log(running() ? 'running' : 'stopped');
