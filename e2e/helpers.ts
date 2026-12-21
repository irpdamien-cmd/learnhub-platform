import { expect, type Page } from '@playwright/test';

export const PAGES: Record<string, string[]> = {
  STUDENT: ['', 'library', 'tests', 'sessions', 'fees', 'my-reports', 'my-certificate', 'timetable', 'office-classes', 'weekly', 'agreement', 'messages', 'account'],
  TEACHER: ['', 'materials', 'questions', 'assessments', 'assessments/new', 'marks', 'timetable', 'sessions', 'office-classes', 'weekly', 'documents', 'agreement', 'messages'],
  HEAD_OF_SCHOOL: ['', 'students', 'finance', 'materials', 'assessments', 'exam-reviews', 'timetable', 'sessions', 'classes', 'reports', 'marks', 'office-classes', 'weekly', 'documents', 'agreements'],
  ACCOUNTANT: ['', 'students', 'payments', 'accounts', 'finance', 'corrections', 'sessions', 'weekly', 'documents'],
  STUDENT_AFFAIRS: ['', 'applications', 'students', 'timetable', 'sessions', 'enquiries', 'certificates', 'agreements', 'office-classes', 'weekly', 'documents'],
  MAIN_ADMIN: ['', 'applications', 'students', 'payments', 'accounts', 'finance', 'corrections', 'materials', 'assessments', 'exam-reviews', 'timetable', 'sessions', 'classes', 'reports', 'enquiries', 'schools', 'staff', 'catalogue', 'prices', 'settings', 'history', 'system', 'documents', 'certificates', 'agreements', 'office-classes', 'weekly', 'marks'],
};

/** Uses the demonstration sign-in, which exists only in the development and demo environments. */
export async function signInAs(page: Page, role: string) {
  const r = await page.request.post('/api/auth/demo', { data: { role }, headers: { 'x-learnhub': '1' } });
  expect(r.ok(), await r.text()).toBe(true);
}
