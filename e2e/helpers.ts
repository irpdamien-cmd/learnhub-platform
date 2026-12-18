import { expect, type Page } from '@playwright/test';

export const PAGES: Record<string, string[]> = {
  STUDENT: ['', 'library', 'tests', 'fees', 'my-reports', 'timetable', 'messages', 'account'],
  TEACHER: ['', 'materials', 'questions', 'assessments', 'assessments/new', 'timetable', 'messages'],
  HEAD_OF_SCHOOL: ['', 'students', 'finance', 'materials', 'assessments', 'exam-reviews', 'timetable', 'classes', 'reports'],
  ACCOUNTANT: ['', 'students', 'payments', 'accounts', 'finance', 'corrections'],
  STUDENT_AFFAIRS: ['', 'applications', 'students', 'timetable', 'enquiries'],
  MAIN_ADMIN: ['', 'applications', 'students', 'payments', 'accounts', 'finance', 'corrections', 'materials', 'assessments', 'exam-reviews', 'timetable', 'classes', 'reports', 'enquiries', 'schools', 'staff', 'catalogue', 'prices', 'settings', 'history', 'system'],
};

/** Uses the demonstration sign-in, which exists only in the development and demo environments. */
export async function signInAs(page: Page, role: string) {
  const r = await page.request.post('/api/auth/demo', { data: { role }, headers: { 'x-learnhub': '1' } });
  expect(r.ok(), await r.text()).toBe(true);
}
