import type { RoleName } from './generated/prisma/enums.js';

/** Only the Main Administrator ever holds these. They cannot be granted to another role. */
export const RESERVED = [
  'users.manage',
  'schools.manage',
  'settings.manage',
  'audit.view',
  'fees.manage',
  'finance.adjust',
  'students.correct_number',
  'results.override',
  'documents.manage',
  'system.view',
] as const;

export const GRANTABLE = [
  'catalogue.manage',
  'calendar.manage',
  'classes.manage',
  'teachers.view',
  'applications.review',
  'students.view',
  'students.manage',
  'students.records',
  'certificates.manage',
  'documents.view',
  'finance.view',
  'finance.verify',
  'finance.record',
  'finance.request_adjustment',
  'finance.totals',
  'content.create',
  'content.approve',
  'assessments.create',
  'integrity.review',
  'attendance.record',
  'attendance.view',
  'timetable.manage',
  'sessions.view',
  'sessions.manage',
  'marks.view',
  'reports.prepare',
  'reports.approve',
  'learn',
] as const;

export type Permission = (typeof RESERVED)[number] | (typeof GRANTABLE)[number];

/** Starting point. The Main Administrator can change it in settings, except for reserved ones. */
export const DEFAULTS: Record<RoleName, readonly Permission[]> = {
  MAIN_ADMIN: [...RESERVED, ...GRANTABLE.filter((p) => p !== 'learn' && p !== 'assessments.create')],
  HEAD_OF_SCHOOL: [
    // A partner school may have no Student Affairs officer, so its head teacher accepts students and places them in classes.
    'applications.review', 'students.manage',
    'calendar.manage', 'classes.manage', 'teachers.view', 'students.view', 'finance.totals', 'content.approve',
    'integrity.review', 'attendance.view', 'timetable.manage', 'marks.view', 'reports.prepare', 'reports.approve',
    'students.records', 'documents.view', 'sessions.view', 'sessions.manage',
  ],
  ACCOUNTANT: ['students.view', 'finance.view', 'finance.verify', 'finance.record', 'finance.request_adjustment', 'finance.totals', 'documents.view', 'sessions.view'],
  STUDENT_AFFAIRS: ['applications.review', 'students.view', 'students.manage', 'students.records', 'certificates.manage', 'documents.view', 'attendance.view', 'attendance.record', 'sessions.view', 'sessions.manage'],
  TEACHER: ['content.create', 'assessments.create', 'attendance.record', 'attendance.view', 'marks.view'],
  STUDENT: ['learn'],
};

export const PRIVILEGED: readonly RoleName[] = ['MAIN_ADMIN', 'HEAD_OF_SCHOOL', 'ACCOUNTANT', 'STUDENT_AFFAIRS'];

export function permissionsFor(role: RoleName, overrides: Partial<Record<RoleName, string[]>> = {}): Set<Permission> {
  const custom = overrides[role];
  if (role === 'MAIN_ADMIN' || role === 'STUDENT' || !custom) return new Set(DEFAULTS[role]);
  // Reserved and unknown names are dropped here too, so a bad setting cannot escalate a role.
  return new Set(GRANTABLE.filter((p) => p !== 'learn' && custom.includes(p)));
}
