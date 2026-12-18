// Saves the outcome of a test run where the System and tests page reads it.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const dir = resolve(import.meta.dirname, '../test-results');
export function record(file, area, ranAt, cases, extra = {}) {
  mkdirSync(dir, { recursive: true });
  const passed = cases.filter((c) => c.ok).length;
  writeFileSync(resolve(dir, `${file}.json`), `${JSON.stringify({ area, ranAt, passed, failed: cases.length - passed, cases, ...extra }, null, 1)}\n`);
}
