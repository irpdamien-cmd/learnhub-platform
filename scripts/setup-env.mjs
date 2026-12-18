// Creates .env with random secrets. Never overwrites an existing file.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const target = resolve(root, '.env');
if (existsSync(target)) {
  console.log('.env already exists');
} else {
  const text = readFileSync(resolve(root, '.env.example'), 'utf8')
    .replace('learnhub:CHANGE_ME@', `learnhub:${randomBytes(18).toString('hex')}@`)
    .replace('APP_SECRET=CHANGE_ME', `APP_SECRET=${randomBytes(32).toString('hex')}`);
  writeFileSync(target, text, { mode: 0o600 });
  console.log('.env created');
}
