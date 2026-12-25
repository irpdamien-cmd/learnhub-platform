import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Me, Need, Public } from './auth.js';
import { addDays, type CurrentUser, Db, inSchool, kigaliTime, kigaliToday, takes } from './common.js';
import { config, ROOT } from './config.js';
import { libraryFilter } from './content.js';
import { Finance } from './finance.js';
import { Settings } from './settings.js';
import { Storage } from './storage.js';
import { Worker } from './worker.js';

const startedAt = new Date();

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly db: Db, private readonly finance: Finance, private readonly settings: Settings) {}

  @Get()
  async get(@Me() me: CurrentUser) {
    if (me.role === 'STUDENT') return { role: me.role, ...(await this.student(me)) };
    if (me.role === 'TEACHER') return { role: me.role, ...(await this.teacher(me)) };
    return { role: me.role, ...(await this.staff(me)) };
  }

  private async student(me: CurrentUser) {
    const student = me.studentId ? await this.db.student.findUnique({ where: { id: me.studentId }, include: { class: { select: { name: true } }, combination: { select: { name: true, code: true, subjects: { select: { subject: { select: { id: true, name: true } } } } } } } }) : null;
    if (!student) return { student: null };
    const account = await this.finance.summary(this.db, student.id);
    if (student.status !== 'ACTIVE') return { student: { status: student.status, registrationNumber: student.registrationNumber }, account };
    const now = new Date();
    const library = await libraryFilter(this.db, student.id);
    const sessions = await this.db.personalSession.findMany({ where: { studentId: student.id, status: { in: ['REQUESTED', 'ADMITTED'] }, endsAt: { gt: now } }, orderBy: { startsAt: 'asc' }, take: 3, select: { id: true, startsAt: true, status: true, subject: { select: { name: true } } } });
    const [lessons, assessments, materials, finished, marks, results] = await Promise.all([
      this.db.lesson.findMany({ where: { classId: student.classId ?? '00000000-0000-0000-0000-000000000000', ...takes(student), status: 'SCHEDULED', endsAt: { gt: now } }, orderBy: { startsAt: 'asc' }, take: 5, select: { id: true, startsAt: true, endsAt: true, online: true, subject: { select: { name: true } } } }),
      this.db.assessment.findMany({ where: { classId: student.classId ?? '00000000-0000-0000-0000-000000000000', ...takes(student), published: true, closesAt: { gt: now }, attempts: { none: { studentId: student.id, status: { not: 'IN_PROGRESS' } } } }, orderBy: { closesAt: 'asc' }, take: 5, select: { id: true, title: true, opensAt: true, closesAt: true, subject: { select: { name: true } } } }),
      this.db.material.groupBy({ by: ['subjectId'], where: library, _count: true }),
      this.db.lessonProgress.findMany({ where: { studentId: student.id, completedAt: { not: null }, material: library }, select: { material: { select: { subjectId: true } } } }),
      this.db.attendance.groupBy({ by: ['status'], where: { studentId: student.id }, _count: true }),
      this.db.attempt.findMany({
        where: { studentId: student.id, status: 'GRADED', assessment: { OR: [{ release: 'IMMEDIATE' }, { released: true }, { release: 'AFTER_CLOSE', closesAt: { lt: now } }] } }, orderBy: { submittedAt: 'asc' }, take: 50,
        select: { id: true, percentage: true, passed: true, submittedAt: true, assessment: { select: { title: true, subject: { select: { name: true } } } } },
      }),
    ]);
    return {
      student: { status: student.status, registrationNumber: student.registrationNumber, class: student.class?.name ?? null, combination: student.combination.name, code: student.combination.code, only: student.subjectIds.length > 0 },
      account, lessons, sessions, assessments, results,
      attendance: Object.fromEntries(marks.map((m) => [m.status, m._count])),
      progress: student.combination.subjects.filter(({ subject }) => !student.subjectIds.length || student.subjectIds.includes(subject.id)).map(({ subject }) => ({ ...subject, total: materials.find((m) => m.subjectId === subject.id)?._count ?? 0, done: finished.filter((f) => f.material.subjectId === subject.id).length })),
    };
  }

  private async teacher(me: CurrentUser) {
    const now = new Date();
    const today = kigaliToday();
    const [classes, lessons, unmarked, toGrade, rejected, waiting] = await Promise.all([
      this.db.teacherAssignment.findMany({ where: { teacherId: me.id, class: { year: { current: true } } }, select: { id: true, subject: { select: { id: true, name: true } }, class: { select: { id: true, name: true, _count: { select: { students: true } } } } } }),
      this.db.lesson.findMany({ where: { teacherId: me.id, status: 'SCHEDULED', endsAt: { gt: now }, startsAt: { lt: kigaliTime(addDays(today, 7), 0) } }, orderBy: { startsAt: 'asc' }, take: 8, select: { id: true, startsAt: true, endsAt: true, online: true, subject: { select: { name: true } }, class: { select: { name: true } } } }),
      this.db.lesson.findMany({ where: { teacherId: me.id, status: 'SCHEDULED', endsAt: { lt: now } }, orderBy: { startsAt: 'desc' }, take: 10, select: { id: true, startsAt: true, subject: { select: { name: true } }, class: { select: { name: true } } } }),
      this.db.attempt.groupBy({ by: ['assessmentId'], where: { status: 'PENDING_GRADING', assessment: { authorId: me.id } }, _count: true }),
      this.db.material.findMany({ where: { authorId: me.id, versions: { some: { status: 'REJECTED' } } }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } }),
      this.db.materialVersion.count({ where: { status: 'SUBMITTED', material: { authorId: me.id } } }),
    ]);
    const sessionsWaiting = await this.db.personalSession.count({ where: { teacherId: me.id, status: 'REQUESTED' } });
    const titles = await this.db.assessment.findMany({ where: { id: { in: toGrade.map((g) => g.assessmentId) } }, select: { id: true, title: true } });
    return {
      sessionsWaiting, classes, lessons, unmarked, toGrade: toGrade.map((g) => ({ id: g.assessmentId, title: titles.find((t) => t.id === g.assessmentId)?.title, count: g._count })),
      rejected: rejected.filter((m) => m.versions[0]?.status === 'REJECTED').map((m) => ({ id: m.id, title: m.title, reason: m.versions[0]!.rejectionReason })), waiting,
    };
  }

  private async staff(me: CurrentUser) {
    const can = (p: string) => me.permissions.has(p as never);
    const school = inSchool(me);
    const maybe = <T>(ok: boolean, run: () => Promise<T>) => (ok ? run() : Promise.resolve(null));
    const limit = await this.settings.get('attendance.alert_absences');
    const [students, byCombination, applications, content, integrity, reports, lessons, absences, schools, staff, marks] = await Promise.all([
      maybe(can('students.view'), () => this.db.student.groupBy({ by: ['status'], where: school, _count: true })),
      maybe(can('students.view'), () => this.db.$queryRaw<{ code: string; count: number }[]>`SELECT c.code, count(*)::int AS count FROM "Student" s JOIN "Combination" c ON c.id = s."combinationId" WHERE s.status = 'ACTIVE' AND (${me.schoolId}::uuid IS NULL OR s."schoolId" = ${me.schoolId}::uuid) GROUP BY c.code ORDER BY count DESC, c.code`),
      maybe(can('applications.review'), () => this.db.application.groupBy({ by: ['status'], where: { ...school, status: { not: 'DRAFT' } }, _count: true })),
      maybe(can('content.approve'), () => this.db.materialVersion.count({ where: { status: 'SUBMITTED', material: school } })),
      maybe(can('integrity.review'), () => this.db.attempt.count({ where: { status: 'UNDER_REVIEW', assessment: school } })),
      maybe(can('reports.approve'), () => this.db.academicReport.count({ where: { status: 'SUBMITTED', student: school } })),
      maybe(can('timetable.manage'), () => this.db.lesson.count({ where: { class: school, status: { not: 'CANCELLED' }, startsAt: { gte: kigaliTime(kigaliToday(), 0), lt: kigaliTime(addDays(kigaliToday(), 1), 0) } } })),
      maybe(can('attendance.view'), () => this.db.$queryRaw<{ id: string; name: string; number: string; count: number }[]>`
        SELECT s.id, u."fullName" AS name, s."registrationNumber" AS number, count(*)::int AS count FROM "Attendance" a
        JOIN "Student" s ON s.id = a."studentId" JOIN "User" u ON u.id = s."userId" JOIN "Lesson" l ON l.id = a."lessonId"
        WHERE a.status = 'ABSENT' AND l."startsAt" > now() - interval '30 days' AND (${me.schoolId}::uuid IS NULL OR s."schoolId" = ${me.schoolId}::uuid)
        GROUP BY s.id, u."fullName", s."registrationNumber" HAVING count(*) >= ${limit} ORDER BY count DESC LIMIT 20`),
      maybe(can('schools.manage'), () => this.db.school.count({ where: { active: true } })),
      maybe(can('users.manage'), () => this.db.user.groupBy({ by: ['role'], where: { status: 'ACTIVE' }, _count: true })),
      maybe(can('marks.view'), () => this.db.$queryRaw<{ subject: string; average: number; passed: number; total: number }[]>`
        SELECT sub.name AS subject, round(avg(t.percentage)::numeric, 1)::float AS average, count(*) FILTER (WHERE t.passed)::int AS passed, count(*)::int AS total
        FROM "Attempt" t JOIN "Assessment" a ON a.id = t."assessmentId" JOIN "Subject" sub ON sub.id = a."subjectId"
        WHERE t.status = 'GRADED' AND (${me.schoolId}::uuid IS NULL OR a."schoolId" = ${me.schoolId}::uuid) GROUP BY sub.name ORDER BY sub.name`),
    ]);
    const counts = (rows: { _count: number; status?: string; role?: string }[] | null) => rows && Object.fromEntries(rows.map((r) => [r.status ?? r.role, r._count]));
    const sessionsWaiting = can('sessions.view') ? await this.db.personalSession.count({ where: { status: 'REQUESTED', student: school } }) : null;
    return {
      sessionsWaiting, students: counts(students), byCombination, applications: counts(applications), contentWaiting: content, integrityWaiting: integrity, reportsWaiting: reports, lessonsToday: lessons, absences,
      schools, staff: counts(staff), marks,
      claimsWaiting: can('finance.verify') ? await this.db.paymentClaim.count({ where: { status: 'PENDING', student: school } }) : null,
      adjustmentsWaiting: can('finance.adjust') ? await this.db.adjustmentRequest.count({ where: { status: 'PENDING' } }) : null,
    };
  }
}

@Controller('system')
export class SystemController {
  constructor(private readonly db: Db, private readonly storage: Storage, private readonly worker: Worker) {}

  @Public() @Get('health')
  async health() {
    try {
      await this.db.$queryRaw`SELECT 1`;
    } catch {
      throw new ServiceUnavailableException('Database is not reachable');
    }
    return { ok: true };
  }

  /** Feeds the test dashboard. Test results are read from the files the test runs wrote, with their dates. */
  @Need('system.view') @Get('status')
  async status() {
    const t0 = performance.now();
    const [{ version }] = await this.db.$queryRaw<[{ version: string }]>`SELECT current_setting('server_version') AS version`;
    const dbMs = Math.round(performance.now() - t0);
    const [messages, videos, migrations] = await Promise.all([
      this.db.notificationDelivery.groupBy({ by: ['status'], _count: true }),
      this.db.materialVersion.groupBy({ by: ['videoState'], _count: true }),
      this.db.$queryRaw<{ name: string }[]>`SELECT migration_name AS name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY finished_at`,
    ]);
    const dir = join(ROOT, 'test-results');
    const files = (await readdir(dir).catch(() => [])).filter((f) => f.endsWith('.json'));
    const tests = await Promise.all(files.map(async (f) => JSON.parse(await readFile(join(dir, f), 'utf8')) as unknown));
    const pkg = JSON.parse(await readFile(join(ROOT, 'apps/api/package.json'), 'utf8')) as { version: string };
    return {
      version: pkg.version, environment: config.APP_ENV, startedAt, node: process.version, memoryMb: Math.round(process.memoryUsage().rss / 1048576),
      database: { ok: true, version, responseMs: dbMs, migrations: migrations.length },
      storage: { driver: config.STORAGE_DRIVER, ok: await this.storage.writable() },
      email: { driver: config.MAIL_DRIVER, sendsRealEmail: config.MAIL_DRIVER === 'smtp', queue: Object.fromEntries(messages.map((m) => [m.status, m._count])) },
      video: Object.fromEntries(videos.map((v) => [v.videoState, v._count])),
      jobs: this.worker.status, tests,
    };
  }
}
