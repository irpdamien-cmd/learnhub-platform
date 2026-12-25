import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createTransport, type Transporter } from 'nodemailer';
import { Db, type Tx } from './common.js';
import { config, ROOT } from './config.js';
import { Settings } from './settings.js';

/** Built-in wording. An administrator can replace any of these; {name} style fields are filled in. */
export const TEMPLATES: Record<string, { subject: string; body: string }> = {
  'account.verify': { subject: 'Confirm your LearnHub email', body: 'Dear {name},\n\nPlease confirm your email address to start your application:\n{link}\n\nThe link works for 24 hours.' },
  'account.exists': { subject: 'You already have a LearnHub account', body: 'Dear {name},\n\nSomeone tried to register with this email, but you already have an account. Sign in here:\n{link}' },
  'account.invited': { subject: 'Your LearnHub staff account', body: 'Dear {name},\n\nAn account has been created for you. Choose your password here:\n{link}\n\nThe link works for 3 days.' },
  'account.reset': { subject: 'Reset your LearnHub password', body: 'Dear {name},\n\nChoose a new password here:\n{link}\n\nThe link works for 1 hour. If you did not ask for this, ignore this email.' },
  'application.submitted': { subject: 'Application received: {reference}', body: 'Dear {name},\n\nWe have received your application. Your reference is {reference}. We will email you once your documents are checked.' },
  'application.new': { subject: 'New application {reference}', body: 'Dear {name},\n\n{applicant} has submitted application {reference}. It is waiting for review.' },
  'application.documents': { subject: 'More documents needed for {reference}', body: 'Dear {name},\n\nWe need something more before we can decide on your application:\n\n{note}\n\nSign in to LearnHub to upload it.' },
  'application.approved': { subject: 'You are eligible to join LearnHub', body: 'Dear {name},\n\nYour application {reference} is approved. To receive your registration number, please pay at least {amount} RWF by {due}. Sign in for payment instructions.' },
  'application.rejected': { subject: 'Decision on your application {reference}', body: 'Dear {name},\n\nWe are sorry that we cannot accept your application.\n\nReason: {note}' },
  'student.registered': { subject: 'Your registration number: {number}', body: 'Dear {name},\n\nWelcome to LearnHub. Your registration number is {number}. Your learning account is now open.' },
  'payment.verified': { subject: 'Payment confirmed: {amount} RWF', body: 'Dear {name},\n\nWe have confirmed your payment of {amount} RWF. Receipt: {receipt}. Remaining balance: {balance} RWF.' },
  'payment.rejected': { subject: 'Payment not confirmed', body: 'Dear {name},\n\nWe could not confirm the payment with reference {reference}.\n\nReason: {note}' },
  'payment.due': { subject: 'Payment due on {due}', body: 'Dear {name},\n\n{amount} RWF is due on {due} ({label}).' },
  'payment.list': { subject: 'Payments to follow up, {date}', body: 'Dear {name},\n\n{overdue} students are late with a payment and {soon} must pay within 3 days.\n\n{list}\n\nOpen Student accounts in LearnHub to see each account. Every line shows the student ID that students use as payment reference.' },
  'payment.overdue': { subject: 'Payment overdue', body: 'Dear {name},\n\n{amount} RWF was due on {due} and has not been confirmed. Please pay or contact the accounts office.' },
  'content.reviewed': { subject: '{title}: {decision}', body: 'Dear {name},\n\nYour material "{title}" was {decision}.\n{note}' },
  'content.submitted': { subject: 'Material waiting for approval', body: 'Dear {name},\n\n{author} submitted "{title}" for approval.' },
  'content.published': { subject: 'New {subject} material', body: 'Dear {name},\n\n"{title}" is now in your {subject} library.' },
  'lesson.reminder': { subject: '{subject} class at {time}', body: 'Dear {name},\n\nThis is a reminder that your {subject} class will begin in about {minutes} minutes.\nDate: {date}. Time: {time}.\nAccess your LearnHub account to join.' },
  'lesson.cancelled': { subject: '{subject} class cancelled', body: 'Dear {name},\n\nYour {subject} class on {date} at {time} is cancelled.\n{note}' },
  'lesson.changed': { subject: '{subject} class moved', body: 'Dear {name},\n\nYour {subject} class is now on {date} at {time}.' },
  'session.requested': { subject: '{student} asks for a personal session', body: 'Dear {name},\n\n{student} would like a personal {subject} session with you.\nTime: {when}.\nWhat about: {topic}\n\nSign in to LearnHub and choose Personal sessions to admit or decline it.' },
  'session.staff': { subject: 'Personal session {state}', body: 'Dear {name},\n\nA personal session is {state}.\nStudent: {student}\nTeacher: {teacher}\nSubject: {subject}\nTime: {when}\nPrice: {price} RWF, apart from the usual fees.\n{note}' },
  'session.admitted': { subject: 'Your {subject} session is admitted', body: 'Dear {name},\n\n{teacher} will teach you {subject}.\nTime: {when}.\nPrice: {price} RWF, apart from your usual fees.\n\nSign in to LearnHub and choose Personal sessions to pay for it.' },
  'session.declined': { subject: 'Your {subject} session was declined', body: 'Dear {name},\n\n{teacher} cannot teach you {subject} at this time: {when}.\nReason: {note}\n\nYou pay nothing. Please choose another time.' },
  'session.cancelled': { subject: 'Personal {subject} session cancelled', body: 'Dear {name},\n\nThe personal {subject} session of {student} is cancelled.\nTime: {when}.\nReason: {note}' },
  'session.paid': { subject: 'Personal session paid: {student}', body: 'Dear {name},\n\nThe payment for the personal {subject} session of {student} is confirmed.\nTime: {when}.\nYou can open the session 15 minutes before it starts.' },
  'assessment.published': { subject: 'New assessment: {title}', body: 'Dear {name},\n\n"{title}" in {subject} opens on {opens} and closes on {closes}.' },
  'assessment.closing': { subject: '{title} closes soon', body: 'Dear {name},\n\n"{title}" closes on {closes} and you have not submitted it yet.' },
  'assessment.result': { subject: 'Result ready: {title}', body: 'Dear {name},\n\nYour result for "{title}" is ready. Sign in to see it.' },
  'certificate.ready': { subject: 'Your certificate is ready', body: 'Dear {name},\n\nCongratulations. Your certificate for {course} is ready. Sign in to see it. Student Affairs gives you the printed copy.' },
  'document.shared': { subject: 'A document was shared with you: {title}', body: 'Dear {name},\n\n"{title}" was shared with you. You find it under Documents in your LearnHub account.' },
  'weekly.ready': { subject: 'Your weekly report is ready', body: 'Dear {name},\n\nYour report for the week of {week} is ready. Sign in to read or download it under Weekly reports.' },
  'office.planned': { subject: '{title}: class at the office', body: 'Dear {name},\n\nA class with the teachers and school leaders is planned at the office.\nPlace: {place}\n{dates}' },
  'office.reminder': { subject: '{title} on {date}', body: 'Dear {name},\n\nPlease remember the class at the office.\nDate: {date}. Time: {time}.\nPlace: {place}' },
  'office.cancelled': { subject: '{title} on {date} is cancelled', body: 'Dear {name},\n\nThe class at the office on {date} is cancelled.\n{note}' },
  'report.ready': { subject: 'Your academic report is ready', body: 'Dear {name},\n\nYour {kind} report is ready to download from your LearnHub account.' },
};

/** The same words as the plain text, set in Times New Roman with LearnHub's colours. */
export function mailHtml(subject: string, body: string): string {
  const safe = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const words = safe(body).replace(/https?:\/\/[^\s<]+/g, (url) => `<a href="${url}" style="color:#005fcc">${url}</a>`).replace(/\n/g, '<br>');
  return `<!doctype html><html lang="en"><body style="margin:0;background:#f3f5fa"><div style="max-width:560px;margin:0 auto;padding:24px 16px;font:17px/1.5 'Times New Roman',Times,serif;color:#111827"><div style="background:#001f54;border-bottom:4px solid #ff7a00;color:#fff;padding:14px 20px;font-size:21px;font-weight:bold">LearnHub</div><div style="background:#fff;padding:22px 20px"><h1 style="margin:0 0 14px;font-size:21px;color:#001f54">${safe(subject)}</h1>${words}</div></div></body></html>`;
}

const fill = (template: string, vars: Record<string, string>) => template.replace(/\{(\w+)\}/g, (whole, key: string) => vars[key] ?? whole);

@Injectable()
export class Notifier {
  private readonly log = new Logger('Notifier');
  private readonly mail: Transporter | null;

  constructor(private readonly db: Db, private readonly settings: Settings) {
    this.mail = config.MAIL_DRIVER === 'smtp' ? createTransport(config.SMTP_URL) : null;
  }

  /**
   * Saves the notification with the caller's transaction, so it is sent only if the
   * change itself is saved. The same dedupeKey is never stored twice.
   */
  async send(tx: Tx, userIds: string | string[], template: string, vars: Record<string, string>, dedupeKey: string): Promise<void> {
    const ids = [...new Set(Array.isArray(userIds) ? userIds : [userIds])];
    if (ids.length === 0) return;
    const custom = await tx.notificationTemplate.findUnique({ where: { key: template } });
    const source = custom ?? TEMPLATES[template];
    if (!source) throw new Error(`Unknown template ${template}`);
    const users = await tx.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, pushDevices: { select: { token: true }, take: 1 } } });
    // Links to confirm an address or set a password must not sit in the in-app list.
    const secretLink = template.startsWith('account.');
    const rows = users.map((u) => {
      const all = { name: u.fullName, ...vars };
      return {
        id: randomUUID(), userId: u.id, template, title: fill(source.subject, all), body: fill(source.body, all),
        dedupeKey: ids.length === 1 ? dedupeKey : `${dedupeKey}:${u.id}`, push: u.pushDevices.length > 0 && !secretLink,
      };
    });
    const created = await tx.notification.createManyAndReturn({
      data: rows.map(({ push: _, ...row }) => row), skipDuplicates: true, select: { id: true },
    });
    const fresh = new Set(created.map((c) => c.id));
    await tx.notificationDelivery.createMany({
      data: rows.filter((r) => fresh.has(r.id)).flatMap((r) => [
        { notificationId: r.id, channel: 'email' },
        ...(r.push ? [{ notificationId: r.id, channel: 'push' }] : []),
      ]),
    });
  }

  /** Sends waiting messages. Safe to run in several processes: each row is claimed by one. */
  async deliver(batch = 50): Promise<number> {
    const claimed = await this.db.$queryRaw<{ id: string }[]>`
      UPDATE "NotificationDelivery" SET attempts = attempts + 1, "sentAt" = now()
      WHERE id IN (
        SELECT id FROM "NotificationDelivery"
        WHERE status = 'QUEUED' AND attempts < 5
          AND ("sentAt" IS NULL OR "sentAt" < now() - interval '2 minutes' * attempts)
        ORDER BY id LIMIT ${batch} FOR UPDATE SKIP LOCKED
      ) RETURNING id`;
    for (const { id } of claimed) {
      const row = await this.db.notificationDelivery.findUniqueOrThrow({
        where: { id }, include: { notification: { include: { user: { include: { pushDevices: true } } } } },
      });
      const { user, title, body } = row.notification;
      try {
        if (row.channel === 'email') await this.email(user.email, title, body);
        else await this.push(user.pushDevices.map((d) => d.token), title, body);
        await this.db.notificationDelivery.update({ where: { id }, data: { status: 'SENT', sentAt: new Date(), error: null } });
        // These messages carry one-time links, so the text is not kept after sending.
        if (row.notification.template.startsWith('account.')) {
          await this.db.notification.update({ where: { id: row.notificationId }, data: { body: '(one-time link removed after sending)' } });
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.log.warn(`Delivery ${id} failed: ${message}`);
        await this.db.notificationDelivery.update({
          where: { id }, data: { error: message.slice(0, 500), status: row.attempts >= 5 ? 'FAILED' : 'QUEUED' },
        });
      }
    }
    return claimed.length;
  }

  /** Website enquiries go to the official address. A failure is tried again on the next run. */
  async forwardEnquiries(): Promise<void> {
    const to = await this.settings.get('institution.email');
    for (const e of await this.db.enquiry.findMany({ where: { forwardedAt: null }, orderBy: { createdAt: 'asc' }, take: 50 })) {
      await this.email(to, `Website enquiry from ${e.name.replace(/[\r\n]/g, ' ')}`, `${e.message}\n\nFrom: ${e.name}\nEmail: ${e.email}\nPhone: ${e.phone ?? 'not given'}`, e.email);
      await this.db.enquiry.update({ where: { id: e.id }, data: { forwardedAt: new Date() } });
    }
  }

  private async email(to: string, subject: string, body: string, replyTo?: string): Promise<void> {
    if (this.mail) {
      await this.mail.sendMail({ from: config.MAIL_FROM, to, subject, text: body, html: mailHtml(subject, body), ...(replyTo ? { replyTo } : {}) });
      return;
    }
    const dir = resolve(ROOT, config.MAIL_DIR);
    await mkdir(dir, { recursive: true });
    const name = `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}.txt`;
    await writeFile(join(dir, name), `To: ${to}\nSubject: ${subject}\n\n${body}\n`);
  }

  private async push(tokens: string[], title: string, body: string): Promise<void> {
    if (config.APP_ENV === 'test' || tokens.length === 0) return;
    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(tokens.map((to) => ({ to, title, body }))), signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Push service answered ${res.status}`);
  }
}
