// Tests of the rules and of every backend workflow: node scripts/test.mjs
import { globSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { run } from 'node:test';
import { record } from './record.mjs';

const root = resolve(import.meta.dirname, '..');
let failed = 0;
for (const [file, area, pattern, note] of [
  ['rules', 'Rules for fees, admission, marking, retakes and timetables', 'packages/rules/test/*.test.ts', undefined],
  ['api', 'Backend workflows and permissions', 'apps/api/test/*.test.ts', 'Run on a real PostgreSQL database that is created for the test and removed afterwards.'],
]) {
  const started = new Date();
  const cases = [];
  const files = globSync(pattern, { cwd: root }).map((f) => join(root, f));
  const stream = run({ files, concurrency: false });
  const add = (ok) => (t) => {
    if (t.details.type === 'suite' || files.some((f) => t.name === f || f.endsWith(t.name))) { if (!ok) console.error(t.details.error?.cause ?? t.details.error); return; }
    cases.push({ name: t.name, ok });
    console.log(`${ok ? 'ok    ' : 'FAILED'} ${t.name}`);
    if (!ok) console.error(t.details.error?.cause ?? t.details.error);
  };
  stream.on('test:pass', add(true));
  stream.on('test:fail', add(false));
  for await (const _ of stream);
  if (!cases.length) { console.error(`No test ran in ${pattern}`); failed++; }
  failed += cases.filter((c) => !c.ok).length;
  record(file, area, started, cases, note ? { note } : {});
}
process.exit(failed ? 1 : 0);
