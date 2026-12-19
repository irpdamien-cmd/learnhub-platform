// Writes docs/api.md from the routes in the code: npm run docs:api
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'apps/api/src');
const groups = new Map();
for (const file of readdirSync(src).filter((f) => f.endsWith('.ts'))) {
  let base = null;
  for (const line of readFileSync(join(src, file), 'utf8').split('\n')) {
    const c = /^@Controller\('([^']*)'\)/.exec(line.trim());
    if (c) { base = c[1]; groups.set(base, []); }
    const r = /@(Get|Post|Put|Patch|Delete)\((?:'([^']*)')?\)/.exec(line);
    if (!base || !r || !line.trim().startsWith('@')) continue;
    const need = /@Need\(([^)]*)\)/.exec(line)?.[1].replace(/'/g, '`').replace(/, /g, ' or ');
    groups.get(base).push(`| ${r[1].toUpperCase()} | \`/api/${base}${r[2] ? `/${r[2]}` : ''}\` | ${line.includes('@Public()') ? 'Everyone' : need ?? 'Anyone signed in'} |`);
  }
}
writeFileSync(join(root, 'docs/api.md'), `# API

This page is made from the code with \`npm run docs:api\`. The website and the app use the same routes. Input and output are JSON, except for files.

## Signing in

\`POST /api/auth/login\` with \`{ "email", "password" }\` sets a cookie for browsers. Apps add \`"client": "mobile"\`, receive a \`token\`, and send it as \`Authorization: Bearer TOKEN\`. Browser requests that change something also need the header \`x-learnhub: 1\`; this stops requests forged by other websites.

A 403 answer with \`"code": "MFA_SETUP"\` or \`"MFA_REQUIRED"\` means that the second sign-in step is missing. Use \`/api/auth/mfa/setup\` and \`/api/auth/mfa/verify\`.

## Answers

| Status | Meaning |
|---|---|
| 400 | The input is not valid. \`fields\` lists each problem as \`{ "path", "message" }\` |
| 401 | Not signed in |
| 403 | Not allowed |
| 404 | Not found, or not yours |
| 409 | The state does not allow it, for example a clash in the timetable |
| 429 | Too many attempts |
| 500 | A fault. \`reference\` helps to find it in the server log |

Times are ISO 8601 in UTC. Days are \`YYYY-MM-DD\` in Kigali. Money is in whole Rwandan francs.

## Routes

The last column is the permission that is needed. The table of roles is in [architecture and permissions](02-architecture-and-permissions.md). Staff of a school only reach records of that school.

${[...groups].map(([name, rows]) => `### ${name}\n\n| Method | Address | Needs |\n|---|---|---|\n${rows.join('\n')}`).join('\n\n')}
`);
console.log('docs/api.md is ready');
