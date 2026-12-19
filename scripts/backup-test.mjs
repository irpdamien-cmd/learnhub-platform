// Proves that a backup can be restored: node scripts/backup-test.mjs
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { record } from './record.mjs';
import { root, startStack } from './stack.mjs';

const started = new Date();
const cases = [];
const check = (name, ok) => { cases.push({ name, ok: !!ok }); console.log(`${ok ? 'ok    ' : 'FAILED'} ${name}`); };
const stack = await startStack({ api: 4500, web: 0 });
const copy = new URL(stack.env.DATABASE_URL);
copy.pathname += '_copy';
const name = copy.pathname.slice(1);
const main = new pg.Client({ connectionString: stack.env.DATABASE_URL });
const dir = join(stack.folder, 'backups');
const env = { ...stack.env, BACKUP_DIR: dir };
const over = { ...env, DATABASE_URL: copy.href, STORAGE_DIR: join(stack.folder, 'files-copy') };
const run = (script, args, e) => spawnSync(process.execPath, [join(root, 'scripts', script), ...args], { env: e, encoding: 'utf8' });
const content = async (href) => {
  const c = new pg.Client({ connectionString: href });
  await c.connect();
  const out = {};
  for (const { tablename } of (await c.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY 1`)).rows) {
    out[tablename] = createHash('sha256').update((await c.query(`SELECT to_jsonb(t)::text AS l FROM ${c.escapeIdentifier(tablename)} t ORDER BY 1`)).rows.map((r) => r.l).join('\n')).digest('hex');
  }
  await c.end();
  return out;
};
const tree = (d) => readdirSync(d, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name).slice(d.length) + createHash('sha256').update(readFileSync(join(f.parentPath, f.name))).digest('hex')).sort().join();
try {
  await main.connect();
  for (let i = 0; i < 120; i++) { if ((await main.query(`SELECT 1 FROM "MaterialVersion" WHERE "videoState" = 'READY'`)).rowCount) break; await new Promise((r) => setTimeout(r, 1000)); }
  process.kill(stack.apiPid); // nothing may change while the two copies are compared
  await new Promise((r) => setTimeout(r, 1000));
  const made = run('backup.mjs', [], env);
  console.log(made.stdout, made.stderr);
  check('A backup of the database and the files is made', made.status === 0);
  const folder = join(dir, readdirSync(dir).find((f) => f.startsWith('learnhub-')));
  await main.query(`CREATE DATABASE ${name}`);
  execFileSync(process.execPath, [join(root, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy'], { cwd: join(root, 'apps/api'), env: over, stdio: 'pipe' });
  const back = run('restore.mjs', [folder], over);
  console.log(back.stdout, back.stderr);
  check('The backup is restored into an empty database', back.status === 0);
  check('Every record is the same in the restored copy', JSON.stringify(await content(stack.env.DATABASE_URL)) === JSON.stringify(await content(copy.href)));
  check('Every file is the same in the restored copy', tree(join(stack.folder, 'files')) === tree(over.STORAGE_DIR));
  const c = new pg.Client({ connectionString: copy.href });
  await c.connect();
  check('Payment history still cannot be changed after a restore', await c.query(`UPDATE "LedgerEntry" SET amount = 1`).then(() => false, (e) => /append-only/.test(e.message)));
  check('New payment records continue the numbering', (await c.query(`SELECT nextval(pg_get_serial_sequence('"LedgerEntry"', 'number'))::int > max(number) AS ok FROM "LedgerEntry"`)).rows[0].ok);
  await c.end();
  check('A restore over existing data is refused', run('restore.mjs', [folder], over).status !== 0);
} finally {
  await main.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`).catch(() => {});
  await main.end().catch(() => {});
  await stack.stop();
  rmSync(stack.folder, { recursive: true, force: true });
}
record('backup', 'Backup and recovery', started, cases);
process.exit(cases.every((c) => c.ok) ? 0 : 1);
