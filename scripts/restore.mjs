// Restores a backup into an EMPTY database: node scripts/restore.mjs BACKUP_FOLDER
// First run the migrations on the new database. The database user must be allowed to switch off triggers (a superuser).
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { cp } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';
import pg from 'pg';

const root = resolve(import.meta.dirname, '..');
if (existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'));
if (!process.argv[2]) throw new Error('Give the folder of the backup');
const from = resolve(process.argv[2]);
const manifest = JSON.parse(readFileSync(join(from, 'manifest.json'), 'utf8'));

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  const has = (await db.query('SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY migration_name')).rows.map((r) => r.migration_name);
  if (JSON.stringify(has) !== JSON.stringify(manifest.migrations)) throw new Error('The database has another version than the backup. Use the code of the same version, run the migrations, then restore.');
  if ((await db.query('SELECT 1 FROM "User" LIMIT 1')).rowCount) throw new Error('This database already has people in it. Restore into an empty database.');
  await db.query('BEGIN');
  // Links between tables and the rules against changing history are checked again for everything added later.
  await db.query('SET LOCAL session_replication_role = replica');
  for (const [name, { rows, sha256 }] of Object.entries(manifest.tables)) {
    const table = db.escapeIdentifier(name);
    const hash = createHash('sha256');
    let count = 0;
    let batch = [];
    const flush = async () => {
      if (batch.length) count += (await db.query(`INSERT INTO ${table} SELECT * FROM jsonb_populate_recordset(NULL::${table}, $1::jsonb)`, [`[${batch.join(',')}]`])).rowCount;
      batch = [];
    };
    for await (const line of createInterface({ input: createReadStream(join(from, `${name}.ndjson.gz`)).pipe(createGunzip()), crlfDelay: Infinity })) {
      hash.update(`${line}\n`);
      batch.push(line);
      if (batch.length === 500) await flush();
    }
    await flush();
    if (count !== rows || hash.digest('hex') !== sha256) throw new Error(`${name} is damaged in this backup. Nothing was restored.`);
  }
  const { rows: counters } = await db.query(`SELECT table_name, column_name, pg_get_serial_sequence(quote_ident(table_name), column_name) AS sequence FROM information_schema.columns WHERE table_schema = 'public' AND column_default LIKE 'nextval%'`);
  for (const c of counters) await db.query(`SELECT setval($1, GREATEST((SELECT max(${db.escapeIdentifier(c.column_name)}) FROM ${db.escapeIdentifier(c.table_name)}), 1))`, [c.sequence]);
  await db.query('COMMIT');
} finally {
  await db.end();
}
const files = join(dirname(from), 'files');
if (existsSync(files)) await cp(files, resolve(root, process.env.STORAGE_DIR ?? '.data/files'), { recursive: true });
console.log(`Restored the backup of ${manifest.createdAt}`);
