// Writes the pages around the preview pictures: one for the website with its dashboards, one for the phone app.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './stack.mjs';

const PAGES = {
  'website.html': {
    title: 'LearnHub website demo', about: 'the LearnHub website: the public pages and the dashboards of six roles',
    intro: 'Press the menus and buttons to move around. Choose another dashboard above the pictures, or press Sign in and pick a person.',
    groups: { SITE: 'Public website', STUDENT: 'Student', TEACHER: 'Teacher', HEAD_OF_SCHOOL: 'Head of School', STUDENT_AFFAIRS: 'Student Affairs', ACCOUNTANT: 'Accountant', MAIN_ADMIN: 'Main Administrator' },
  },
  'app.html': {
    title: 'LearnHub mobile app demo', about: 'the LearnHub app for students and teachers on Android and iPhone',
    intro: 'This is the app for Android phones and iPhones. Press Sign in, then use the menu at the bottom. The last pages of the list show what a teacher sees.', groups: { APP: 'Phone app' },
  },
};

export function writePages(out = join(root, '.data/preview')) {
  const template = readFileSync(join(root, 'scripts/preview.html'), 'utf8');
  for (const [file, { groups, ...words }] of Object.entries(PAGES)) {
    const page = Object.entries({ ...words, groups: JSON.stringify(groups) }).reduce((t, [k, v]) => t.replaceAll(`{{${k}}}`, v), template);
    writeFileSync(join(out, file), page);
  }
}
if (import.meta.main) writePages();
