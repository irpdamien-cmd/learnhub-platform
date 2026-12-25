import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { Assessments } from './assessment.js';
import { addDays, Db, formatKigali, kigaliToday } from './common.js';
import { config } from './config.js';
import { Media } from './content.js';
import { Finance, francs } from './finance.js';
import { Notifier } from './notifications.js';
import { remindOfficeClasses } from './office.js';
import { Reports } from './reports.js';
import { PersonalSessions } from './sessions.js';
import { Settings } from './settings.js';
import { onShared, share } from './shared.js';
import { monday } from './weekly.js';

/**
 * Background work. All state is in PostgreSQL, so a restart loses nothing, and
 * notification keys stop a repeated run from telling anyone twice.
 */
@Injectable()
export class Worker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger('Worker');
  private readonly timers: NodeJS.Timeout[] = [];
  private readonly running = new Map<string, Promise<void>>();
  /** Last result of each job, shown on the system status page. */
  status: Record<string, { at: Date; ok: boolean; error?: string }> = {};

  constructor(
    private readonly db: Db, private readonly notifier: Notifier, private readonly media: Media,
    private readonly assessments: Assessments, private readonly finance: Finance, private readonly settings: Settings, private readonly reports: Reports,
    private readonly sessions: PersonalSessions,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    onShared<Worker['status']>('jobs', (status) => { this.status = status; });
    if (config.RUN_WORKER !== 'true' || config.APP_ENV === 'test') return;
    // A conversion cut off by a restart starts again.
    await this.db.materialVersion.updateMany({ where: { videoState: 'PROCESSING' }, data: { videoState: 'QUEUED' } });
    this.every('messages', 5, async () => { while ((await this.notifier.deliver()) === 50); });
    this.every('enquiries', 15, () => this.notifier.forwardEnquiries());
    this.every('video', 10, async () => { while (await this.media.transcodeNext()); });
    this.every('expired-attempts', 20, async () => { await this.assessments.closeExpired(); });
    this.every('lesson-reminders', 60, () => this.lessonReminders());
    this.every('personal-sessions', 60, async () => { await this.sessions.tidy(); await this.sessions.remind(await this.settings.get('reminders.lesson_minutes')); });
    this.every('assessment-reminders', 300, () => this.assessmentReminders());
    this.every('cleaning', 3600, () => this.clean());
    this.every('payment-reminders', 3600, () => this.paymentReminders());
    this.every('office-class-reminders', 3600, () => remindOfficeClasses(this.db, this.notifier));
    this.every('report-marks', 300, async () => { await this.reports.refresh(); });
    this.every('weekly-reports', 3600, () => this.weeklyReports());
  }

  async onApplicationShutdown(): Promise<void> {
    this.timers.forEach(clearInterval);
    await Promise.race([Promise.allSettled(this.running.values()), new Promise((r) => setTimeout(r, 5000))]);
  }

  private every(name: string, seconds: number, job: () => Promise<void>): void {
    const run = () => {
      if (this.running.has(name)) return;
      const work = job()
        .then(() => { this.status[name] = { at: new Date(), ok: true }; })
        .catch((error: unknown) => {
          const message = error instanceof Error ? error.message : String(error);
          this.status[name] = { at: new Date(), ok: false, error: message.slice(0, 300) };
          this.log.error(`${name}: ${message}`);
        })
        .finally(() => { this.running.delete(name); share('jobs', this.status); });
      this.running.set(name, work);
    };
    run();
    this.timers.push(setInterval(run, seconds * 1000));
  }

  /** Removes sign-in records that are no longer of use. */
  private async clean(): Promise<void> {
    const old = new Date(Date.now() - 30 * 86_400_000);
    await this.db.rateLimit.deleteMany({ where: { resetAt: { lt: new Date() } } });
    await this.db.session.deleteMany({ where: { OR: [{ expiresAt: { lt: old } }, { revokedAt: { lt: old } }] } });
    await this.db.authToken.deleteMany({ where: { expiresAt: { lt: old } } });
  }

  async lessonReminders(now = new Date()): Promise<void> {
    const minutes = await this.settings.get('reminders.lesson_minutes');
    const lessons = await this.db.lesson.findMany({
      where: { status: 'SCHEDULED', startsAt: { gt: now, lte: new Date(now.getTime() + minutes * 60_000) } },
      include: { subject: true, class: { include: { students: { where: { status: 'ACTIVE' }, select: { userId: true } } } } },
    });
    for (const l of lessons) {
      // The start time is part of the key, so a moved lesson gets a new reminder.
      const key = `lesson:${l.id}:${l.startsAt.getTime()}`;
      const vars = {
        subject: l.subject.name, minutes: String(Math.round((l.startsAt.getTime() - now.getTime()) / 60_000)),
        date: formatKigali(l.startsAt, { dateStyle: 'full' }), time: formatKigali(l.startsAt, { timeStyle: 'short' }),
      };
      for (const userId of [l.teacherId, ...l.class.students.map((s) => s.userId)]) {
        if (await this.db.notification.findUnique({ where: { dedupeKey: `${key}:${userId}` }, select: { id: true } })) continue;
        await this.db.$transaction((tx) => this.notifier.send(tx, userId, 'lesson.reminder', vars, `${key}:${userId}`));
      }
    }
  }

  async assessmentReminders(now = new Date()): Promise<void> {
    const soon = await this.db.assessment.findMany({ where: { published: true, opensAt: { lte: now }, closesAt: { gt: now, lte: new Date(now.getTime() + 24 * 3_600_000) } } });
    for (const a of soon) {
      const students = await this.db.student.findMany({ where: { classId: a.classId, status: 'ACTIVE', attempts: { none: { assessmentId: a.id } } }, select: { userId: true } });
      for (const s of students) {
        await this.db.$transaction((tx) => this.notifier.send(tx, s.userId, 'assessment.closing', { title: a.title, closes: formatKigali(a.closesAt, { dateStyle: 'medium', timeStyle: 'short' }) }, `closing:${a.id}:${s.userId}`));
      }
    }
  }

  /** On Monday from 6:00, tells everyone that the report of the week before is ready. */
  async weeklyReports(now = new Date()): Promise<void> {
    const today = kigaliToday(now);
    if (monday(today) !== today || Number(formatKigali(now, { hour: '2-digit', hour12: false })) < 6) return;
    const week = addDays(today, -7);
    const label = formatKigali(new Date(week), { dateStyle: 'long' });
    const people = await this.db.user.findMany({ where: { status: 'ACTIVE', createdAt: { lt: new Date(today) }, OR: [{ role: { not: 'STUDENT' } }, { student: { status: 'ACTIVE' } }], notifications: { none: { dedupeKey: { startsWith: `weekly:${week}:` } } } }, select: { id: true } });
    for (const { id } of people) await this.db.$transaction((tx) => this.notifier.send(tx, id, 'weekly.ready', { week: label }, `weekly:${week}:${id}`));
  }

  async paymentReminders(): Promise<void> {
    const today = kigaliToday();
    const students = await this.db.student.findMany({ where: { status: { in: ['AWAITING_PAYMENT', 'ACTIVE'] }, billings: { some: {} } }, select: { id: true, userId: true, schoolId: true, registrationNumber: true, user: { select: { fullName: true } } } });
    const follow: { schoolId: string; late: boolean; line: string }[] = [];
    for (const s of students) {
      const { next, overdueAmount } = await this.finance.summary(this.db, s.id);
      if (!next) continue;
      const due = formatKigali(new Date(next.dueOn), { dateStyle: 'long' });
      const who = `${s.registrationNumber ?? 'No student ID yet'}, ${s.user.fullName}`;
      if (next.dueOn < today) {
        await this.db.$transaction((tx) => this.notifier.send(tx, s.userId, 'payment.overdue', { amount: francs(overdueAmount), due }, `overdue:${s.id}:${next.dueOn}`));
        follow.push({ schoolId: s.schoolId, late: true, line: `Late: ${who}, ${francs(overdueAmount)} RWF since ${due}` });
      } else if (next.dueOn <= addDays(today, 3)) {
        await this.db.$transaction((tx) => this.notifier.send(tx, s.userId, 'payment.due', { amount: francs(next.amount), due, label: next.label }, `due:${s.id}:${next.dueOn}`));
        follow.push({ schoolId: s.schoolId, late: false, line: `Due soon: ${who}, ${francs(next.amount)} RWF on ${due}` });
      }
    }
    // Once a day each accountant gets the list for the schools they look after.
    const accountants = await this.db.user.findMany({ where: { role: 'ACCOUNTANT', status: 'ACTIVE' }, select: { id: true, schoolId: true } });
    for (const a of accountants) {
      const mine = follow.filter((f) => !a.schoolId || f.schoolId === a.schoolId);
      if (!mine.length) continue;
      const vars = { date: formatKigali(new Date(today), { dateStyle: 'long' }), overdue: String(mine.filter((f) => f.late).length), soon: String(mine.filter((f) => !f.late).length), list: mine.map((f) => f.line).join('\n') };
      await this.db.$transaction((tx) => this.notifier.send(tx, a.id, 'payment.list', vars, `payment-list:${a.id}:${today}`));
    }
  }
}
