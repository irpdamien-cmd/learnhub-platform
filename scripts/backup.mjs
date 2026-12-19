// Backs up the database and the files: node scripts/backup.mjs
// BACKUP_DIR (default .data/backups) should be on another disk or server. BACKUP_KEEP_DAYS defaults to 30.
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import pg from 'pg';

const root = resolve(import.meta.dirname, '..');
if (existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'));
const target = resolve(root, process.env.BACKUP_DIR ?? '.data/backups');
const files = resolve(root, process.env.STORAGE_DIR ?? '.data/files');
const keep = Number(process.env.BACKUP_KEEP_DAYS ?? 30);
const name = `learnhub-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}`;
const work = join(target, `${name}.part`);
await mkdir(work, { recursive: true });

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const manifest = { createdAt: new Date(), migrations: [], tables: {} };
try {
  // One snapshot, so payments and marks agree with each other even while people are working.
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  manifest.migrations = (await db.query('SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY migration_name')).rows.map((r) => r.migration_name);
  const { rows: tables } = await db.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY 1`);
  for (const { tablename } of tables) {
    const table = db.escapeIdentifier(tablename);
    const hash = createHash('sha256');
    let rows = 0;
    await db.query(`DECLARE c NO SCROLL CURSOR FOR SELECT to_jsonb(t)::text AS line FROM ${table} t`);
    const lines = async function* () {
      for (;;) {
        const batch = (await db.query('FETCH 1000 FROM c')).rows;
        if (!batch.length) return;
        rows += batch.length;
        const text = `${batch.map((r) => r.line).join('\n')}\n`;
        hash.update(text);
        yield text;
      }
    };
    await pipeline(Readable.from(lines()), createGzip(), createWriteStream(join(work, `${tablename}.ndjson.gz`), { mode: 0o600 }));
    await db.query('CLOSE c');
    manifest.tables[tablename] = { rows, sha256: hash.digest('hex') };
  }
  await db.query('COMMIT');
} finally {
  await db.end();
}
await writeFile(join(work, 'manifest.json'), JSON.stringify(manifest, null, 1), { mode: 0o600 });

// A stored file never changes after it is saved, so only new ones are copied.
let copied = 0;
if (existsSync(files)) {
  for (const f of await readdir(files, { recursive: true, withFileTypes: true })) {
    if (!f.isFile() || f.name.endsWith('.part')) continue;
    const from = join(f.parentPath, f.name);
    const to = join(target, 'files', from.slice(files.length + 1));
    if (existsSync(to)) continue;
    await mkdir(dirname(to), { recursive: true });
    await copyFile(from, `${to}.part`);
    await rename(`${to}.part`, to);
    copied++;
  }
}
await rename(work, join(target, name));

for (const old of await readdir(target)) {
  const at = /^learnhub-(\d{4}-\d{2}-\d{2})T[\d-]{8}$/.exec(old)?.[1];
  if (at && Date.parse(at) < Date.now() - keep * 86_400_000) await rm(join(target, old), { recursive: true });
}
console.log(`Backup ${name}: ${Object.values(manifest.tables).reduce((n, t) => n + t.rows, 0)} records, ${copied} new files`);
