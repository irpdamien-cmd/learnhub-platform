// Browser tests on a fresh copy of the system: node scripts/e2e.mjs [playwright options]
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { record } from './record.mjs';
import { root, startStack } from './stack.mjs';

const stack = await startStack();
let code = 1;
try {
  const started = new Date();
  code = spawnSync(process.execPath, [join(root, 'node_modules/@playwright/test/cli.js'), 'test', ...process.argv.slice(2)], { cwd: root, stdio: 'inherit', env: { ...stack.env, DEMO_PASSWORD: stack.password, STACK_DIR: stack.folder } }).status ?? 1;
  const report = join(root, 'test-results/browser/report.json');
  // Only a complete run is recorded, so the dashboard never shows a part as the whole.
  if (process.argv.length === 2 && existsSync(report)) {
    const cases = [];
    const walk = (suite) => { suite.specs?.forEach((s) => s.tests.forEach((t) => cases.push({ name: `${s.title} (${t.projectName})`, ok: t.status === 'expected', skipped: t.status === 'skipped' }))); suite.suites?.forEach(walk); };
    JSON.parse(readFileSync(report, 'utf8')).suites.forEach(walk);
    record('browser', 'Browser workflows, pages and accessibility', started, cases.filter((c) => !c.skipped).map(({ name, ok }) => ({ name, ok })), { note: 'Run in Microsoft Edge at computer and phone size. Accessibility rules: WCAG 2.2 A and AA, automatic checks only.' });
  }
} finally {
  // The copy is deleted with its logs, so the last server log stays here for a failed check.
  copyFileSync(join(stack.folder, 'api.log'), join(root, '.data/last-api.log'));
  await stack.stop();
}
process.exit(code);
