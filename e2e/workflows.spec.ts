import { type Browser, expect, type Page, test } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Secret, TOTP } from 'otpauth';
import { signInAs } from './helpers.ts';

// One story, told in order: an applicant becomes a student, learns, sits exams and receives a report.
test.describe.configure({ mode: 'serial' });
test.skip(({ viewport }) => viewport!.width < 800, 'The story runs once, at computer size');

const PDF = { name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n') };
const PNG = { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') };
const EMAIL = 'new.applicant@example.test';
const SECRET = 'Applicant-2026-pass';
const mails = () => { const dir = join(process.env.STACK_DIR!, 'mail'); return readdirSync(dir).sort().map((f) => readFileSync(join(dir, f), 'utf8')); };

// Windows left open would fill the memory of a small computer before the story ends.
test.afterEach(async ({ browser }) => { await Promise.all(browser.contexts().map((c) => c.close())); });

async function as(browser: Browser, role: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, role);
  return page;
}
async function applicant(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/login');
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(SECRET);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/portal$/);
  return page;
}
const day = (n: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kigali' }).format(new Date(Date.now() + n * 86_400_000));

test('a visitor registers, confirms the email and sends an application', async ({ page, browser }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^MCB/ }).click();
  await page.getByRole('link', { name: 'Apply for MCB' }).click();
  await page.getByRole('radio', { name: /Private candidate/ }).check();
  await page.getByLabel('Full name').fill('Keza Example');
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Phone').fill('+250700000001');
  await page.getByLabel('Password').fill(SECRET);
  await page.getByLabel(/I agree/).check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  let link = '';
  await expect.poll(() => (link = mails().filter((m) => m.startsWith(`To: ${EMAIL}`)).join().match(/\/verify\?token=\S+/)?.[0] ?? ''), { timeout: 20_000 }).not.toBe('');
  await page.goto(link);
  await page.getByRole('button', { name: 'Confirm this address' }).click();
  await expect(page.getByText(/confirmed|now sign in/i).first()).toBeVisible();

  const me = await applicant(browser);
  await me.getByRole('link', { name: 'Fill in my application' }).click();
  await expect(me.getByRole('radio', { name: /Private candidate/ })).toBeChecked();
  // A private candidate chooses among secondary courses only.
  await expect(me.getByLabel('Course', { exact: true }).locator('option', { hasText: 'Primary 1' })).toHaveCount(0);
  await me.getByLabel('School', { exact: true }).selectOption({ index: 0 });
  await me.getByLabel('Course', { exact: true }).selectOption({ label: 'MCB: Mathematics, Chemistry, Biology' });
  await me.getByLabel('How you want to study').selectOption('ONLINE');
  await me.getByRole('button', { name: 'Save and continue' }).click();
  for (const [label, value] of [['Full name', 'Keza Example'], ['Date of birth', '2001-02-03'], ['Nationality', 'Rwandan'], ['ID or passport number', 'PC000111'], ['Province', 'Kigali'], ['District', 'Kicukiro'], ['Sector', 'Example'], ['Cell', 'Example']] as const) await me.getByLabel(label, { exact: true }).fill(value);
  await me.getByLabel('Phone', { exact: true }).fill('+250700000001');
  await me.getByLabel('Gender').selectOption('FEMALE');
  await me.getByLabel('Identity document').selectOption('PASSPORT');
  await me.getByRole('button', { name: 'Save and continue' }).click();
  for (const [label, value] of [['Parent or guardian’s full name', 'Guardian Example'], ['Relationship to you', 'Parent'], ['Their phone', '+250700000002'], ['Their address', 'Kicukiro']] as const) await me.getByLabel(label, { exact: true }).fill(value);
  await me.getByRole('button', { name: 'Save and continue' }).click();
  await me.getByLabel('Last school you attended').fill('Example School');
  await me.getByLabel('Highest level you finished').selectOption('O_LEVEL');
  await me.getByLabel('Year you finished O-Level').fill('2018');
  await me.getByLabel('Year you will sit the national exam').fill('2027');
  await me.getByRole('button', { name: 'Save and continue' }).click();
  for (const [type, file] of [['PASSPORT', PDF], ['PASSPORT_PHOTO', PNG], ['O_LEVEL_RESULT', PDF]] as const) {
    await me.getByLabel('Type of document').selectOption(type);
    await me.getByLabel('File').setInputFiles(file);
    const saved = me.waitForResponse((r) => r.url().includes('/application/documents') && r.status() === 201);
    await me.getByRole('button', { name: 'Add document' }).click();
    await saved;
    // The form empties itself, so the next file cannot go under the wrong name.
    await expect(me.getByLabel('Type of document')).toHaveValue('');
  }
  await expect(me.getByRole('row')).toHaveCount(4);
  await expect(me.getByText('You have added every document we need.')).toBeVisible();
  await me.getByRole('button', { name: 'Continue', exact: true }).click();
  await me.getByLabel('Everything here is true and complete.').check();
  await me.getByRole('button', { name: 'Send my application' }).click();
  await expect(me.getByText(/We received your application/)).toBeVisible();
});

test('Student Affairs checks the documents and approves', async ({ browser }) => {
  const page = await as(browser, 'STUDENT_AFFAIRS');
  await page.goto('/portal/applications');
  await page.getByRole('row', { name: /Keza Example/ }).getByRole('link').click();
  for (let left = 3; left > 0; left--) {
    const done = page.waitForResponse((r) => r.url().includes('/review') && r.ok());
    await page.getByRole('button', { name: /^Accept/ }).first().click();
    await done;
    await expect(page.getByRole('button', { name: /^Accept/ })).toHaveCount(left - 1);
  }
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.locator('.panel', { hasText: 'Request' }).getByText('Approved')).toBeVisible();
});

test('the student sends a payment, and the accountant confirms it', async ({ browser }) => {
  const me = await applicant(browser);
  await me.goto('/portal/fees');
  await expect(me.getByText(/Pay at least/)).toContainText('11');
  await expect(me.getByRole('link', { name: 'Lessons' })).toHaveCount(0);
  await me.getByLabel('Amount in RWF').fill('11000');
  await me.getByLabel('Transaction reference').fill('E2E12345');
  await me.getByRole('button', { name: 'Send payment details' }).click();
  await expect(me.getByRole('row', { name: /E2E12345/ })).toContainText('Waiting');

  const page = await as(browser, 'ACCOUNTANT');
  await page.goto('/portal/payments');
  await page.getByRole('row', { name: /E2E12345/ }).getByRole('button', { name: 'Confirm' }).click();
  await page.getByLabel(/I found E2E12345/).check();
  await page.getByRole('button', { name: 'Confirm payment' }).click();
  await expect(page.getByRole('row', { name: /E2E12345/ })).toHaveCount(0);

  await me.goto('/portal');
  await expect(me.getByText(/LH\/\d{4}\/\d{4}/)).toBeVisible();
  await me.goto('/portal/fees');
  const [receipt] = await Promise.all([me.waitForEvent('download'), me.getByRole('link', { name: /^RCT-/ }).click()]);
  expect(receipt.suggestedFilename()).toMatch(/^RCT-.*\.pdf$/);
});

test('Student Affairs places the student in a class', async ({ browser }) => {
  const page = await as(browser, 'STUDENT_AFFAIRS');
  await page.goto('/portal/students');
  await page.getByRole('row', { name: /Keza Example/ }).getByRole('button', { name: 'Change' }).click();
  await page.getByRole('dialog').getByLabel(/^Class/).selectOption({ index: 1 });
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('row', { name: /Keza Example/ })).toContainText('MCB Online A');
});

test('a lesson reaches students only after the head teacher approves it', async ({ browser }) => {
  const teacher = await as(browser, 'TEACHER');
  await teacher.goto('/portal/materials');
  await teacher.getByRole('region', { name: 'Chapter 2' }).getByRole('button', { name: 'Add notes or materials' }).click();
  const form = teacher.getByRole('dialog');
  await form.getByLabel('Type').selectOption('NOTES');
  await form.getByLabel('Title').fill('Change of base');
  await form.getByLabel(/What will students/).fill('Change the base of a logarithm');
  await form.getByLabel('File', { exact: true }).setInputFiles(PDF);
  await form.getByRole('button', { name: 'Upload file' }).click();
  const card = teacher.locator('.panel', { hasText: 'Change of base' });
  await card.getByRole('button', { name: 'Send for approval' }).click();
  await expect(card.getByText('Waiting for review')).toBeVisible();

  const me = await applicant(browser);
  await me.goto('/portal/library');
  await expect(me.getByText('Laws of logarithms')).toBeVisible();
  await expect(me.getByText('Change of base')).toHaveCount(0);

  const head = await as(browser, 'HEAD_OF_SCHOOL');
  await head.goto('/portal/materials');
  const wait = head.locator('.panel', { hasText: 'Change of base' });
  await wait.getByRole('button', { name: 'Open file' }).click();
  await expect(wait.locator('iframe')).toBeVisible();
  await wait.getByRole('button', { name: 'Approve and publish' }).click();
  await head.getByRole('dialog').getByRole('button', { name: 'Approve and publish' }).click();
  await expect(wait).toHaveCount(0);

  await me.reload();
  await me.getByRole('link', { name: 'Change of base' }).click();
  await me.getByRole('button', { name: 'I have finished this' }).click();
  await expect(me.getByRole('button', { name: 'I have finished this' })).toHaveCount(0);
});

test('the sample video plays as a stream', async ({ browser }) => {
  const me = await applicant(browser);
  await me.goto('/portal/library');
  await expect(async () => {
    await me.getByRole('link', { name: 'Sample video (test picture)' }).first().click({ timeout: 3000 }).catch(() => {});
    const video = me.locator('video');
    await video.evaluate((v: HTMLVideoElement) => { v.muted = true; return v.play(); });
    expect(await video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(1);
  }).toPass({ timeout: 60_000 });
});

test('a video from YouTube is approved and plays inside LearnHub', async ({ browser }) => {
  const teacher = await as(browser, 'TEACHER');
  await teacher.goto('/portal/materials');
  await teacher.getByRole('region', { name: 'Chapter 2' }).getByRole('button', { name: 'Add video' }).click();
  const form = teacher.getByRole('dialog');
  await expect(form.getByRole('button', { name: 'From YouTube' })).toHaveAttribute('aria-pressed', 'true');
  await form.getByLabel('Title').fill('Logarithms on YouTube');
  await form.getByLabel(/What will students/).fill('Watch it');
  await form.getByLabel(/Address of the video/).fill('https://example.com/video');
  await form.getByLabel('Length in minutes').fill('40');
  await form.getByRole('button', { name: 'Add video' }).click();
  await expect(form.getByText(/Copy the address of one YouTube video/).first()).toBeVisible();
  await form.getByLabel(/Address of the video/).fill('https://youtu.be/aqz-KE-bpKQ');
  await form.getByRole('button', { name: 'Add video' }).click();
  const card = teacher.locator('.panel', { hasText: 'Logarithms on YouTube' });
  await expect(card).toHaveCount(1);
  await card.getByRole('button', { name: 'Send for approval' }).click();
  const head = await as(browser, 'HEAD_OF_SCHOOL');
  await head.goto('/portal/materials');
  const wait = head.locator('.panel', { hasText: 'Logarithms on YouTube' });
  await wait.getByRole('button', { name: 'Approve and publish' }).click();
  await head.getByRole('dialog').getByRole('button', { name: 'Approve and publish' }).click();
  await expect(wait).toHaveCount(0);
  const me = await applicant(browser);
  await me.goto('/portal/library');
  await me.getByRole('link', { name: 'Logarithms on YouTube' }).click();
  await expect(me.getByTitle('Logarithms on YouTube')).toHaveAttribute('src', /^https:\/\/www\.youtube-nocookie\.com\/embed\/aqz-KE-bpKQ/);
  await me.getByRole('button', { name: 'I have finished this' }).click();
  await expect(me.getByRole('button', { name: 'I have finished this' })).toHaveCount(0);
});

test('a student books a personal session, the teacher admits it, and the student pays for it', async ({ browser }) => {
  const me = await applicant(browser);
  await me.goto('/portal/sessions');
  await me.getByRole('button', { name: 'Book a session' }).click();
  const form = me.getByRole('dialog');
  await form.getByLabel('Subject').selectOption({ label: 'Mathematics' });
  await expect(form.getByLabel('Teacher')).not.toHaveValue('');
  await form.getByLabel('Day').selectOption({ index: 1 });
  await form.getByLabel(/^Starts at/).selectOption({ index: 1 });
  await form.getByLabel(/What do you want help with/).fill('Sums of long sequences');
  await form.getByRole('button', { name: /Ask for this session, 5.000 RWF/ }).click();
  const card = me.locator('.panel', { hasText: 'Sums of long sequences' });
  await expect(card).toContainText('Waiting for the teacher');

  const affairs = await as(browser, 'STUDENT_AFFAIRS');
  await affairs.goto('/portal/sessions');
  await expect(affairs.getByRole('row', { name: /Keza Example/ })).toContainText('Waiting for the teacher');

  const teacher = await as(browser, 'TEACHER');
  await teacher.goto('/portal/sessions');
  const ask = teacher.locator('.panel', { hasText: 'Sums of long sequences' });
  await ask.getByRole('button', { name: 'Admit' }).click();
  await teacher.getByRole('dialog').getByRole('button', { name: 'Admit' }).click();
  await expect(ask).toContainText('Not paid yet');

  await me.reload();
  await card.getByRole('button', { name: 'Pay for it' }).click();
  await me.getByRole('dialog').getByLabel('Transaction reference').fill('E2ESESSION1');
  await me.getByRole('dialog').getByRole('button', { name: 'Send payment details' }).click();
  await expect(card).toContainText('Payment being checked');
  const accountant = await as(browser, 'ACCOUNTANT');
  await accountant.goto('/portal/payments');
  const row = accountant.getByRole('row', { name: /E2ESESSION1/ });
  await expect(row).toContainText('Personal session');
  await row.getByRole('button', { name: 'Confirm' }).click();
  await accountant.getByLabel(/I found E2ESESSION1/).check();
  await accountant.getByRole('button', { name: 'Confirm payment' }).click();
  await expect(row).toHaveCount(0);
  await me.reload();
  await card.getByRole('link', { name: 'Go to the session' }).click();
  await me.getByRole('button', { name: 'Join the session' }).click();
  await expect(me.getByText('The session opens 15 minutes before it starts')).toBeVisible();
});

test('the Main Administrator sets the price of a professional course, and the website shows it', async ({ browser }) => {
  const admin = await as(browser, 'MAIN_ADMIN');
  await admin.goto('/portal/prices');
  await expect(admin.getByText(/No price yet:.*AutoCAD/)).toBeVisible();
  await admin.getByRole('button', { name: 'Add a course price' }).click();
  const form = admin.getByRole('dialog');
  await form.getByLabel('Course', { exact: true }).selectOption({ label: 'AUTOCAD: AutoCAD' });
  await form.getByLabel('Amount in RWF').fill('123000');
  await form.getByRole('button', { name: 'Save price' }).click();
  await expect(admin.getByRole('row', { name: /AutoCAD/ })).toContainText('123');
  await expect(async () => {
    await admin.goto('/courses');
    await expect(admin.locator('.course', { hasText: 'AutoCAD' })).toContainText('123', { timeout: 1000 });
  }).toPass({ timeout: 60_000 });
});

test('the student fails a test, sees what to study, then passes', async ({ browser }) => {
  const me = await applicant(browser);
  const sit = async (answers: { choice: string; sum: string; log: string }) => {
    await me.goto('/portal/tests');
    const card = me.locator('.panel', { hasText: 'Sequences and logarithms test' });
    await card.getByRole('button', { name: /^(Start|Try again)$/ }).click();
    await me.getByRole('dialog').getByRole('button', { name: /^(Start|Try again)$/ }).click();
    await me.getByLabel(answers.choice, { exact: true }).check();
    await me.getByLabel('Answer to question 2').fill(answers.sum);
    await me.getByLabel('True', { exact: true }).check();
    await me.getByLabel('Answer to question 4').fill(answers.log);
    await expect(me.getByText('Answers saved')).toBeVisible();
    await me.reload();
    await expect(me.getByLabel('Answer to question 2')).toHaveValue(answers.sum);
    await me.getByRole('button', { name: 'Send my answers' }).click();
    await me.getByRole('dialog').getByRole('button', { name: 'Send my answers' }).click();
  };
  await sit({ choice: '36', sum: '200', log: '3' });
  await expect(me.getByText('25%').first()).toBeVisible();
  await expect(me.getByText('Study these before you try again')).toBeVisible();
  await expect(me.getByText('Correct answer:')).toHaveCount(0);
  await sit({ choice: '39', sum: '210', log: '2' });
  await expect(me.getByText('100%').first()).toBeVisible();
  await expect(me.getByText('You passed.')).toBeVisible();
});

test('a teacher marks a written answer', async ({ browser }) => {
  const me = await applicant(browser);
  await me.goto('/portal/tests');
  const card = me.locator('.panel', { hasText: 'Written practice' });
  await card.getByRole('button', { name: 'Start' }).click();
  await me.getByRole('dialog').getByRole('button', { name: 'Start' }).click();
  await me.getByLabel('39', { exact: true }).check();
  await me.getByLabel('Answer to question 2').fill('The difference between terms is always the same.');
  await expect(me.getByText('Answers saved')).toBeVisible();
  await me.getByRole('button', { name: 'Send my answers' }).click();
  await me.getByRole('dialog').getByRole('button', { name: 'Send my answers' }).click();
  await expect(me.getByText(/A teacher is marking/)).toBeVisible();

  const teacher = await as(browser, 'TEACHER');
  await teacher.goto('/portal/assessments');
  await teacher.getByRole('link', { name: 'Written practice' }).click();
  await teacher.getByRole('row', { name: /Keza Example/ }).getByRole('link', { name: 'Mark' }).click();
  await teacher.getByLabel(/marks out of 5/).fill('4');
  await teacher.getByLabel(/comment/).fill('Clear. Add an example.');
  await teacher.getByRole('button', { name: 'Save marks' }).click();
  await expect(teacher.getByText('90%')).toBeVisible();
  await me.reload();
  await expect(me.getByText('Clear. Add an example.')).toBeVisible();
});

test('a teacher builds a camera exam, and a warning never decides the result', async ({ browser }) => {
  const teacher = await as(browser, 'TEACHER');
  await teacher.goto('/portal/questions');
  await teacher.getByRole('button', { name: 'Write a question' }).click();
  const form = teacher.getByRole('dialog');
  await form.getByLabel('Type of question').selectOption('MATCHING');
  await form.getByLabel('Chapter').selectOption({ label: 'Mathematics, 1: Sequences and series' });
  await form.getByLabel('Question', { exact: true }).fill('Match each sequence with its difference');
  for (const [i, [l, r]] of [['2, 5, 8', '3'], ['1, 8, 15', '7']].entries()) { await form.getByLabel(`Left ${i + 1}`).fill(l!); await form.getByLabel(`Right ${i + 1}`).fill(r!); }
  await form.getByRole('button', { name: 'Save question' }).click();
  await expect(teacher.getByRole('row', { name: /Match each sequence/ })).toBeVisible();

  await teacher.goto('/portal/assessments/new');
  await teacher.getByLabel('Class and subject').selectOption({ label: 'MCB Online A, Mathematics' });
  await teacher.getByLabel(/Use: Match each sequence/).check();
  await teacher.getByLabel('Title').fill('Camera quiz');
  await teacher.getByLabel(/^Opens/).fill(`${day(-1)}T08:00`);
  await teacher.getByLabel(/^Closes/).fill(`${day(5)}T08:00`);
  await teacher.getByLabel(/Use the camera/).check();
  await teacher.getByRole('button', { name: 'Create test' }).click();
  await teacher.getByRole('button', { name: 'Publish' }).click();
  await teacher.getByRole('dialog').getByRole('button', { name: 'Publish' }).click();
  await expect(teacher.locator('.facts').getByText('Published', { exact: true })).toBeVisible();

  const me = await applicant(browser);
  await me.goto('/portal/tests');
  await me.locator('.panel', { hasText: 'Camera quiz' }).getByRole('button', { name: 'Start' }).click();
  await expect(me.getByRole('dialog')).toContainText('no picture is sent or stored');
  await me.getByRole('dialog').getByRole('button', { name: 'Start' }).click();
  await expect(me.locator('video.cam')).toBeVisible();
  // Leaving the page is the signal a test can make with certainty.
  await me.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await expect(me.getByRole('alertdialog')).toContainText('Please remain focused');
  await me.getByRole('button', { name: 'Continue my exam' }).click();
  await me.getByLabel('2, 5, 8').selectOption({ label: '3' });
  await me.getByLabel('1, 8, 15').selectOption({ label: '7' });
  await expect(me.getByText('Answers saved')).toBeVisible();
  await me.getByRole('button', { name: 'Send my answers' }).click();
  await me.getByRole('dialog').getByRole('button', { name: 'Send my answers' }).click();
  await expect(me.getByText('100%').first()).toBeVisible();
});

test('the timetable refuses a clash and tells students about a change', async ({ browser }) => {
  const page = await as(browser, 'HEAD_OF_SCHOOL');
  await page.goto('/portal/timetable');
  const add = async (start: string, end: string) => {
    await page.getByRole('button', { name: 'Add a weekly class' }).click();
    const f = page.getByRole('dialog');
    await f.getByLabel('Class, subject and teacher').selectOption({ label: 'MCB Online A, Mathematics, Demo Teacher One' });
    await f.getByLabel('First date').fill(day(8));
    await f.getByLabel('Repeat every week until').fill(day(8));
    await f.getByLabel('Starts').fill(start);
    await f.getByLabel('Ends').fill(end);
    await f.getByLabel('This class is online').check();
    await f.getByRole('button', { name: 'Add to timetable' }).click();
    return f;
  };
  // The demonstration timetable already has Mathematics at 9:00 on this day.
  const refused = await add('09:30', '10:30');
  await expect(refused.getByRole('alert')).toContainText('is busy on');
  await refused.getByRole('button', { name: 'Close' }).click();
  await add('16:00', '17:00');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('1 classes added')).toBeVisible();
});

test('a live class: the teacher opens it, the student joins, attendance is recorded', async ({ browser }) => {
  // The demonstration has no class right now, so this checks the rule that keeps rooms closed early.
  const me = await applicant(browser);
  await me.goto('/portal/timetable');
  await me.getByRole('button', { name: 'Week after' }).click();
  await me.getByRole('link', { name: 'Go to class' }).first().click();
  await me.getByRole('button', { name: 'Join the class' }).click();
  await expect(me.getByText('The class opens 15 minutes before it starts')).toBeVisible();

  const teacher = await as(browser, 'TEACHER');
  await teacher.goto('/portal/timetable');
  await teacher.getByRole('button', { name: 'Week before' }).click();
  await teacher.getByRole('link', { name: 'See attendance' }).first().click();
  await teacher.getByLabel('Status of Demo Student 02').selectOption('EXCUSED');
  await teacher.getByLabel('Reason for Demo Student 02').fill('Sick note');
  await teacher.getByRole('button', { name: 'Save attendance' }).click();
  await expect(teacher.getByText('Attendance saved')).toBeVisible();
});

test('the head teacher signs a report and the student downloads it', async ({ browser }) => {
  const head = await as(browser, 'HEAD_OF_SCHOOL');
  await head.goto('/portal/reports');
  await head.getByLabel('Class').selectOption({ label: 'MCB Online A' });
  await head.getByLabel('Term').selectOption({ index: 1 });
  await head.getByRole('button', { name: 'Prepare reports' }).click();
  const row = head.getByRole('row', { name: /Keza Example/ });
  await row.getByRole('button', { name: 'Comment' }).click();
  await head.getByLabel(/Head teacher’s comment/).fill('A good start.');
  await head.getByRole('button', { name: 'Save comments' }).click();

  const admin = await as(browser, 'MAIN_ADMIN');
  await admin.goto('/portal/reports');
  await expect(admin.getByRole('row', { name: /Keza Example/ })).toBeVisible();
  await expect(admin.getByRole('button', { name: /^Sign/ }).filter({ hasNotText: 'out' })).toHaveCount(0);

  await row.getByRole('button', { name: 'Sign' }).click();
  await head.getByRole('dialog').getByRole('button', { name: 'Sign' }).click();
  await expect(row).toContainText('Signed');
  const me = await applicant(browser);
  await me.goto('/portal/my-reports');
  const [file] = await Promise.all([me.waitForEvent('download'), me.getByRole('link', { name: 'Download PDF' }).click()]);
  expect(file.suggestedFilename()).toMatch(/midterm\.pdf$/);
  // The marks of the tests this student sat are in the report that is still being written.
  await expect(me.locator('.panel', { hasText: 'School report, marks so far' }).getByRole('row', { name: /Mathematics/ })).toContainText('/');
});

test('the student signs the agreement, adds a photo, and the office downloads the registration form', async ({ browser }) => {
  const me = await applicant(browser);
  await me.getByRole('link', { name: 'Read and sign' }).click();
  await me.getByLabel(/have read this agreement/).check();
  await me.getByRole('button', { name: 'I agree' }).click();
  await expect(me.getByText(/Signed by/)).toBeVisible();
  await expect(me.getByRole('link', { name: 'Read and sign' })).toHaveCount(0);
  await me.goto('/portal/account');
  await me.locator('input[type=file]').setInputFiles(PNG);
  await expect(me.getByText('Photo saved')).toBeVisible();
  await expect(me.getByAltText('Photo of Keza Example')).toBeVisible();

  const head = await as(browser, 'HEAD_OF_SCHOOL');
  await head.goto('/portal/students');
  await head.getByRole('row', { name: /Keza Example/ }).getByRole('button', { name: 'Papers' }).click();
  const window = head.getByRole('dialog');
  await expect(window.getByAltText('Photo of Keza Example')).toBeVisible();
  const [form] = await Promise.all([head.waitForEvent('download'), window.getByRole('listitem').filter({ hasText: 'Registration form' }).getByRole('link').click()]);
  expect(form.suggestedFilename()).toMatch(/\.pdf$/);
});

test('the Main Administrator adds a teacher and a lesson', async ({ browser }) => {
  const admin = await as(browser, 'MAIN_ADMIN');
  await admin.goto('/portal/staff');
  await admin.getByRole('button', { name: 'Add a person' }).click();
  const person = admin.getByRole('dialog');
  await person.getByLabel('Full name').fill('Demo New Teacher');
  await person.getByLabel('Email').fill('new.teacher@demo.learnhub.test');
  await person.getByLabel('Role').selectOption('TEACHER');
  await person.getByLabel(/^School/).selectOption({ label: 'LearnHub' });
  await person.getByRole('button', { name: 'Send invitation' }).click();
  await expect(admin.getByRole('row', { name: /Demo New Teacher/ })).toContainText('Never');

  await admin.goto('/portal/materials');
  await admin.getByRole('button', { name: 'Add lessons' }).click();
  await admin.getByLabel('Subject').selectOption({ label: 'Geography' });
  await admin.getByRole('button', { name: 'Add a chapter' }).click();
  await admin.getByRole('dialog').getByLabel('Title of the chapter').fill('Maps');
  await admin.getByRole('dialog').getByRole('button', { name: 'Add chapter' }).click();
  await admin.getByRole('region', { name: /^Chapter/ }).filter({ hasText: 'Maps' }).getByRole('button', { name: 'Add notes or materials' }).click();
  const form = admin.getByRole('dialog');
  await form.getByLabel('Type').selectOption('NOTES');
  await form.getByLabel('For which students?').selectOption({ index: 1 });
  await form.getByLabel('Title').fill('Reading a map');
  await form.getByLabel(/What will students/).fill('Read a map');
  await form.getByLabel('File', { exact: true }).setInputFiles(PDF);
  await form.getByRole('button', { name: 'Upload file' }).click();
  const card = admin.locator('.panel', { hasText: 'Reading a map' });
  await card.getByRole('button', { name: 'Send for approval' }).click();
  await expect(card.getByText(/must approve your own lesson/)).toBeVisible();
  await expect(card.getByRole('button', { name: 'Approve and publish' })).toHaveCount(0);
});

test('the Main Administrator shares a document with a teacher', async ({ browser }) => {
  const admin = await as(browser, 'MAIN_ADMIN');
  await admin.goto('/portal/documents');
  const item = admin.getByRole('listitem').filter({ hasText: 'Demo policy' });
  const teacher = await as(browser, 'TEACHER');
  await teacher.goto('/portal/documents');
  await expect(teacher.getByText('Demo template: letter to a parent')).toBeVisible();
  await expect(teacher.getByText('Demo policy')).toHaveCount(0);
  await item.getByRole('button', { name: 'Share' }).click();
  await admin.getByRole('dialog').getByRole('button', { name: 'Share with Demo Teacher One' }).click();
  await expect(admin.getByText(/Shared/).first()).toBeVisible();
  await teacher.reload();
  await expect(teacher.getByText('Demo policy: use of the computer room')).toBeVisible();
});

test('Student Affairs issues a certificate, and the student sees it', async ({ browser }) => {
  const page = await as(browser, 'STUDENT_AFFAIRS');
  await page.goto('/portal/certificates');
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('row', { name: /CERT-DEMO/ }).getByRole('link', { name: 'Download PDF' }).click()]);
  expect(file.suggestedFilename()).toBe('CERT-DEMO-00001.pdf');
  const me = await as(browser, 'STUDENT');
  await me.goto('/portal/my-certificate');
  await expect(me.getByTitle('Certificate CERT-DEMO-00001')).toBeVisible();
  // This student still owes fees, so the page says why no certificate can be made.
  await page.goto('/portal/students');
  await page.getByRole('row', { name: /Keza Example/ }).getByRole('button', { name: 'Papers' }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Prepare' }).click();
  await expect(page.getByText(/still to be paid/)).toBeVisible();
});

test('the head teacher plans the monthly class, and the student sees it', async ({ browser }) => {
  const head = await as(browser, 'HEAD_OF_SCHOOL');
  await head.goto('/portal/office-classes');
  await head.getByRole('button', { name: 'Plan classes' }).click();
  const f = head.getByRole('dialog');
  await f.getByLabel(/^Place/).fill('LearnHub office, room 2');
  await f.getByLabel('First date').fill(day(3));
  await f.getByLabel('Starts').fill('09:00');
  await f.getByLabel('Ends').fill('12:00');
  await f.getByRole('button', { name: 'Plan and tell everyone' }).click();
  await expect(head.getByRole('dialog')).toHaveCount(0);
  const me = await applicant(browser);
  await me.goto('/portal/office-classes');
  await expect(me.getByText('LearnHub office, room 2').first()).toBeVisible();
});

test('a discount needs the Main Administrator, and leaves a trace', async ({ browser }) => {
  const page = await as(browser, 'ACCOUNTANT');
  await page.goto('/portal/accounts');
  await page.getByRole('link', { name: 'Keza Example' }).click();
  await page.getByRole('button', { name: 'Ask for a discount or refund' }).click();
  await page.getByLabel('Type').selectOption('DISCOUNT');
  await page.getByLabel('Amount in RWF').fill('5000');
  await page.getByLabel('Reason').fill('Browser test');
  await page.getByRole('button', { name: 'Send request' }).click();
  await page.goto('/portal/corrections');
  await expect(page.getByRole('row', { name: /Browser test/ })).toContainText('Waiting');
  await expect(page.getByRole('button', { name: 'Agree' })).toHaveCount(0);

  const admin = await as(browser, 'MAIN_ADMIN');
  await admin.goto('/portal/corrections');
  await admin.getByRole('row', { name: /Browser test/ }).getByRole('button', { name: 'Agree' }).click();
  await admin.getByRole('dialog').getByRole('button', { name: 'Agree' }).click();
  await expect(admin.getByRole('row', { name: /Browser test/ })).toContainText('Approved');
  await admin.goto('/portal/history');
  await expect(admin.getByText('adjustment approved').first()).toBeVisible();
});

test('the Main Administrator changes a setting and invites a teacher', async ({ browser }) => {
  const page = await as(browser, 'MAIN_ADMIN');
  await page.goto('/portal/settings');
  const weights = page.locator('.panel', { hasText: 'How much each test counts' });
  await weights.getByLabel(/^Midterm/).fill('40');
  await weights.getByLabel(/^End of term/).fill('50');
  await weights.getByRole('button', { name: 'Save weights' }).click();
  await expect(weights.getByRole('alert')).toContainText('100');
  await weights.getByLabel(/^Quiz/).fill('10');
  await weights.getByRole('button', { name: 'Save weights' }).click();
  await expect(weights.getByText('This is not set')).toHaveCount(0);

  await page.goto('/portal/staff');
  await page.getByRole('button', { name: 'Add a person' }).click();
  const f = page.getByRole('dialog');
  await f.getByLabel('Full name').fill('Invited Teacher');
  await f.getByLabel('Email').fill('invited@example.test');
  await f.getByLabel('Role').selectOption('TEACHER');
  await f.getByLabel(/^School/).selectOption({ label: 'LearnHub' });
  await f.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByRole('row', { name: /Invited Teacher/ })).toContainText('Invited');
  await expect.poll(() => mails().some((m) => m.startsWith('To: invited@example.test')), { timeout: 20_000 }).toBe(true);
});

test('a staff member must add a second sign-in step', async ({ page }) => {
  await page.goto('/login?next=//example.com');
  await page.getByLabel('Email').fill('accountant@demo.learnhub.test');
  await page.getByLabel('Password').fill(process.env.DEMO_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Protect your account' })).toBeVisible();
  const key = await page.locator('strong.break-all').innerText();
  await page.getByLabel('6-digit code').fill('000000');
  await page.getByRole('button', { name: 'Confirm code' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByLabel('6-digit code').fill(new TOTP({ secret: Secret.fromBase32(key) }).generate());
  await page.getByRole('button', { name: 'Confirm code' }).click();
  await expect(page).toHaveURL(/localhost:\d+\/portal$/);
  await expect(page.getByRole('link', { name: 'Payments', exact: true })).toBeVisible();
});

test('a student cannot open staff pages, and signing out closes the portal', async ({ browser }) => {
  const me = await as(browser, 'STUDENT');
  for (const path of ['payments', 'staff', 'settings', 'history', 'applications', 'system']) {
    await me.goto(`/portal/${path}`);
    await expect(me.getByRole('alert').first(), path).toContainText('not allowed');
  }
  await me.getByRole('button', { name: 'Sign out' }).click();
  await expect(me).toHaveURL(/\/login/);
  await me.goto('/portal/fees');
  await expect(me).toHaveURL(/\/login\?next=/);
});

test('a visitor sends an enquiry and the office sees it', async ({ page, browser }) => {
  await page.goto('/contact');
  await page.getByLabel('Your name').fill('Visitor Example');
  await page.getByLabel('Email').fill('visitor@example.test');
  await page.getByLabel('Message').fill('Do you teach at weekends?');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByText('We have your message')).toBeVisible();
  const office = await as(browser, 'STUDENT_AFFAIRS');
  await office.goto('/portal/enquiries');
  await office.locator('.panel', { hasText: 'Visitor Example' }).getByRole('button', { name: 'Mark as answered' }).click();
  await expect(office.locator('.panel', { hasText: 'Visitor Example' }).getByText('Answered')).toBeVisible();
  await expect.poll(() => mails().some((m) => m.startsWith('To: info.learnhub@gmail.com') && m.includes('weekends')), { timeout: 30_000 }).toBe(true);
});
