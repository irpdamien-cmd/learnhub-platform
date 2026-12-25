import { expect, type Page, test } from '@playwright/test';
import { Secret, TOTP } from 'otpauth';

// The browser build forgets the session when the page reloads, so each test signs in and then moves inside the app.
async function signIn(page: Page, email = 'student@demo.learnhub.test') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => void d.accept());
  await page.goto('/');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(process.env.DEMO_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  return errors;
}
const tab = (page: Page, name: string) => page.getByRole('tab', { name }).click();
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/shots/app-${name}.png` });

test('A wrong password is refused', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Email').fill('student@demo.learnhub.test');
  await page.getByLabel('Password', { exact: true }).fill('not the password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await shot(page, 'login');
});

/** Staff who handle money or records set up an authenticator code the first time. */
async function setUpCode(page: Page) {
  await expect(page.getByText('Set up your sign-in code')).toBeVisible();
  await page.getByRole('button', { name: 'Start' }).click();
  const key = (await page.getByText(/^([A-Z2-7]{4} )+[A-Z2-7]{1,4}$/).innerText()).replace(/ /g, '');
  await page.getByLabel('6-digit code from the app').fill('000000');
  await page.getByRole('button', { name: 'Confirm code' }).click();
  await expect(page.getByText('That code is not correct')).toBeVisible();
  await page.getByLabel('6-digit code from the app').fill(new TOTP({ secret: Secret.fromBase32(key) }).generate());
  await page.getByRole('button', { name: 'Confirm code' }).click();
  await expect(page.getByRole('heading', { name: 'Waiting for you' })).toBeVisible();
}

test('The accountant sets up the sign-in code and confirms a payment by student ID in the app', async ({ page, browser }) => {
  const context = await browser.newContext();
  const student = await context.newPage();
  await signIn(student);
  await tab(student, 'More');
  await student.getByRole('button', { name: 'My fees' }).click();
  const id = (await student.getByText(/LH\/\d{4}\/\d{4}/).filter({ visible: true }).first().innerText()).match(/LH\/\d{4}\/\d{4}/)![0];
  await student.getByLabel('Amount in RWF').fill('3000');
  await student.getByLabel('Transaction reference').fill('APP0002');
  await student.getByRole('button', { name: 'Send payment details' }).click();
  await expect(student.getByText('Sent. We will tell you when it is confirmed.')).toBeVisible();
  await context.close();

  const errors = await signIn(page, 'accountant@demo.learnhub.test');
  await setUpCode(page);
  await expect(page.getByText(/Payments to confirm: \d+/)).toBeVisible();
  await shot(page, 'staff-home');

  await page.getByRole('button', { name: 'Find a student' }).click();
  await page.getByLabel('Name or student ID').fill(id);
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByText(id, { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText(/^Balance: /).filter({ visible: true }).first()).toBeVisible();
  await page.goBack();

  await page.getByRole('button', { name: 'Open', exact: true }).first().click();
  await expect(page.getByText('Reference: APP0002')).toBeVisible();
  const card = page.locator('div').filter({ has: page.getByText('Reference: APP0002') }).filter({ has: page.getByRole('button', { name: 'Confirm payment' }) }).last();
  await expect(card.getByText(`Student ID ${id}`, { exact: false })).toBeVisible();
  await card.getByRole('checkbox').click();
  await shot(page, 'payments');
  const answer = page.waitForResponse((r) => r.url().includes('/verify') && r.request().method() === 'POST');
  await card.getByRole('button', { name: 'Confirm payment' }).click();
  expect((await answer).ok()).toBe(true);
  await expect(page.getByText('Reference: APP0002')).toHaveCount(0);
  await page.getByRole('radio', { name: 'Confirmed', exact: true }).click();
  await expect(page.getByText('Reference: APP0002')).toBeVisible();
  expect(errors).toEqual([]);
});

test('A head teacher sees their own school in the app, and a teacher finds the lesson templates', async ({ page, browser }) => {
  const errors = await signIn(page, 'partner.head@demo.learnhub.test');
  await setUpCode(page);
  await expect(page.getByText(/^Students of /)).toBeVisible();
  await tab(page, 'More');
  await page.getByRole('button', { name: 'User manual and my account' }).click();
  await expect(page.getByText(/Accept applications, put students in classes/)).toBeVisible();
  expect(errors).toEqual([]);

  const context = await browser.newContext();
  const teacher = await context.newPage();
  const theirs = await signIn(teacher, 'teacher@demo.learnhub.test');
  await tab(teacher, 'More');
  await teacher.getByRole('button', { name: 'User manual and my account' }).click();
  await expect(teacher.getByRole('heading', { name: 'Lesson templates' })).toBeVisible();
  for (const name of ['Lesson slides (PowerPoint)', 'Lesson plan (Word)', 'Lesson notes for students (Word)', 'Test or exam paper (Word)']) await expect(teacher.getByRole('button', { name })).toBeVisible();
  expect(theirs).toEqual([]);
  await context.close();
});

test('A student books a personal session, and the teacher admits it in the app', async ({ page, browser }) => {
  const errors = await signIn(page);
  await tab(page, 'More');
  await page.getByRole('button', { name: 'Personal sessions', exact: true }).click();
  await page.getByRole('button', { name: 'Book a session' }).click();
  await page.getByLabel('Subject').selectOption({ label: 'Mathematics' });
  await page.getByLabel('Day').selectOption({ index: 2 });
  await page.getByLabel(/^Starts at/).selectOption({ index: 1 });
  await page.getByLabel('What do you want help with?').fill('Booked in the app');
  await shot(page, 'book');
  await page.getByRole('button', { name: /^Ask for this session, 5.000 RWF/ }).click();
  await expect(page.getByText('Booked in the app').filter({ visible: true })).toBeVisible();
  await expect(page.getByText('Waiting for the teacher').filter({ visible: true }).first()).toBeVisible();
  await shot(page, 'sessions');
  expect(errors).toEqual([]);

  const context = await browser.newContext();
  const teacher = await context.newPage();
  const theirs = await signIn(teacher, 'teacher@demo.learnhub.test');
  await expect(teacher.getByText('Booked in the app')).toBeVisible();
  const before = await teacher.getByRole('button', { name: 'Admit' }).count();
  await shot(teacher, 'teacher');
  await teacher.getByRole('button', { name: 'Admit' }).first().click();
  await expect(teacher.getByRole('button', { name: 'Admit' })).toHaveCount(before - 1);
  await teacher.getByRole('button', { name: 'Decline' }).first().click();
  await teacher.getByLabel('Reason, as the student will read it').fill('I am at the office that day');
  await teacher.getByRole('button', { name: 'Decline' }).first().click();
  await expect(teacher.getByRole('button', { name: 'Decline' })).toHaveCount(before - 2);
  await expect(teacher.getByRole('tab', { name: 'Tests' })).toHaveCount(0);
  await tab(teacher, 'Timetable');
  await expect(teacher.getByText(/^Week of/)).toBeVisible();
  expect(theirs).toEqual([]);
  await context.close();
});

test('A video from YouTube opens inside the app and can be marked as finished', async ({ page }) => {
  const errors = await signIn(page);
  await tab(page, 'Lessons');
  await expect(page.getByRole('link', { name: /Arithmetic sequences/ })).toBeVisible();
  await page.getByRole('link', { name: /A film from YouTube/ }).last().click(); // the home page behind it has the same card
  await expect(page.locator('iframe[src^="https://www.youtube-nocookie.com/embed/"]')).toBeVisible();
  await shot(page, 'youtube');
  await page.getByRole('button', { name: 'I have finished this video' }).click();
  await expect(page.getByRole('button', { name: 'I have finished this video' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('A student sees the home page and the timetable', async ({ page }) => {
  const errors = await signIn(page);
  await expect(page.getByText('LH/').first()).toBeVisible();
  await expect(page.getByText('Your video lessons')).toBeVisible();
  await expect(page.getByText('Next classes')).toBeVisible();
  await shot(page, 'home');
  await tab(page, 'Timetable');
  await page.getByRole('button', { name: 'After' }).click();
  await expect(page.getByText('Demo Teacher One').first()).toBeVisible();
  await shot(page, 'timetable');
  await page.getByRole('button', { name: /^Go to Mathematics/ }).first().click();
  await page.getByRole('button', { name: 'Join the class' }).click();
  await expect(page.getByText('The class opens 15 minutes before it starts')).toBeVisible();
  expect(errors).toEqual([]);
});

test('A student reads notes and keeps them on the phone', async ({ page, context }) => {
  const errors = await signIn(page);
  await tab(page, 'Lessons');
  await page.getByRole('link', { name: /Arithmetic sequences/ }).click();
  const viewer = page.frameLocator('iframe');
  await expect(viewer.locator('canvas').first()).toBeVisible();
  await expect.poll(() => viewer.locator('canvas').first().evaluate((c: HTMLCanvasElement) => { const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data; let dark = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3]! > 0 && d[i]! < 100) dark++; return dark; })).toBeGreaterThan(200);
  await shot(page, 'notes');
  await page.getByRole('button', { name: 'Keep on this phone' }).click();
  await expect(page.getByRole('button', { name: 'Remove from this phone' })).toBeVisible();
  await page.goBack();
  await expect(page.getByText('Saved on this phone')).toBeVisible();
  // With the server out of reach, the list and the note both open from the phone.
  await context.route('**/api/**', (r) => r.abort());
  await page.getByRole('link', { name: /Arithmetic sequences/ }).click();
  await expect(page.frameLocator('iframe').locator('canvas').first()).toBeVisible();
  await page.goBack();
  await tab(page, 'Timetable');
  await tab(page, 'Lessons');
  await expect(page.getByText(/This is the copy saved on your phone/).filter({ visible: true }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('A student signs the agreement on the phone', async ({ page }) => {
  const errors = await signIn(page, 'student09@demo.learnhub.test');
  await page.getByRole('button', { name: 'Read and sign' }).click();
  await page.getByRole('checkbox', { name: /have read this agreement/ }).click();
  await page.getByRole('button', { name: 'I agree' }).click();
  await expect(page.getByText(/Signed by/)).toBeVisible();
  await shot(page, 'agreement');
  expect(errors).toEqual([]);
});

test('A student opens a video lesson and cannot find a download', async ({ page }) => {
  await signIn(page);
  await tab(page, 'Lessons');
  await expect(page.getByRole('link', { name: /Arithmetic sequences/ })).toBeVisible();
  const asked = page.waitForResponse((r) => r.url().includes('/open') && r.ok());
  await page.getByRole('link', { name: /Sample video/ }).last().click(); // the home page behind it has the same card
  expect((await (await asked).json()).kind).toBe('VIDEO');
  await expect(page.locator('video')).toBeVisible();
  await expect(page.getByRole('button', { name: /Keep on this phone|Download/ })).toHaveCount(0);
});

test('A student sits a test and sees the result', async ({ page }) => {
  const errors = await signIn(page);
  await tab(page, 'Tests');
  await page.getByRole('button', { name: 'Start' }).first().click();
  await expect(page.getByText(/Answers saved/)).toBeVisible();
  await page.getByRole('radio', { name: '39', exact: true }).click();
  const essay = page.getByText('Explain how you can tell');
  await page.getByLabel('Answer to question 2').fill(await essay.count() ? 'The difference is always the same.' : '210');
  if (!(await essay.count())) { await page.getByRole('radio', { name: 'True' }).click(); await page.getByLabel('Answer to question 4').fill('2'); }
  await expect(page.getByText(/Saving/)).toHaveCount(0);
  await expect(page.getByText('Answers saved')).toBeVisible();
  await shot(page, 'exam');
  await page.getByRole('button', { name: 'Send my answers' }).click();
  await expect(page.getByText(/You passed|A teacher is marking/).first()).toBeVisible();
  await shot(page, 'result');
  expect(errors).toEqual([]);
});

test('A student sees fees and reports a payment', async ({ page }) => {
  const errors = await signIn(page);
  await tab(page, 'More');
  await shot(page, 'more');
  await page.getByRole('button', { name: 'My fees' }).click();
  await expect(page.getByText('The name you must see')).toBeVisible();
  await expect(page.getByText(/LH\/\d{4}\/\d{4}/).filter({ visible: true }).first()).toBeVisible();
  await page.getByLabel('Amount in RWF').fill('5000');
  await page.getByLabel('Transaction reference').fill('APP0001');
  await page.getByRole('button', { name: 'Send payment details' }).click();
  await expect(page.getByText('Sent. We will tell you when it is confirmed.')).toBeVisible();
  await expect(page.getByText('APP0001')).toBeVisible();
  await page.evaluate(() => scrollTo(0, 0));
  await shot(page, 'fees');
  expect(errors).toEqual([]);
});

test('Reports, messages and account open, and signing out closes the app', async ({ page }) => {
  const errors = await signIn(page);
  const open = async (name: string | RegExp, text: string | RegExp) => {
    await tab(page, 'More');
    await page.getByRole('button', { name }).click();
    await expect(page.getByText(text).filter({ visible: true }).first()).toBeVisible();
    await page.goBack();
  };
  await open('Reports and attendance', 'Attendance');
  await open(/^Messages/, /New|You have no messages/);
  await open('My papers', 'Registration form');
  await open('My account', 'This phone');
  await tab(page, 'More');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
