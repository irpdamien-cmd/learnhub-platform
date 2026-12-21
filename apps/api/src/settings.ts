import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Db } from './common.js';
import { config } from './config.js';
import { onShared, share } from './shared.js';

const percent = z.number().min(0).max(100);
const documents = z.array(z.enum(['NATIONAL_ID', 'PASSPORT_PHOTO', 'O_LEVEL_RESULT', 'A_LEVEL_RESULT']));
const francs = z.number().int('Use whole francs').min(1).max(10_000_000);

/**
 * Every institutional rule that LearnHub can change. A null default means LearnHub's
 * documents do not state the rule, and the feature that needs it says so instead of guessing.
 */
export const SETTINGS = {
  'institution.name': z.string().min(1).default('LEARNHUB Ltd'),
  'institution.email': z.email().default('info.learnhub@gmail.com'),
  'institution.phones': z.array(z.string()).default(['+250785190422', '+250784231070']),
  'institution.address': z.string().default('Kicukiro, Kigali, Rwanda'),

  /** Students dial the code on MTN or Airtel Money, and eKash carries the money to this bank account. */
  'payment.ekash': z
    .object({ bank: z.string().trim().max(60), account: z.string().trim().max(40), payee: z.string().trim().max(120), code: z.string().trim().regex(/^\*[0-9*]+#$/, 'For example *182*1*2#') })
    .default({ bank: config.PAYMENT_BANK, account: config.PAYMENT_ACCOUNT, payee: config.PAYMENT_NAME, code: '*182*1*2#' }),
  /** Share of all fees charged so far in the term, due a number of days after billing or part-way through the term. */
  'payment.plan': z
    .array(z.object({ label: z.string().min(1), cumulativePercent: z.number().gt(0).max(100), daysAfterBilling: z.number().int().min(0).nullable(), termPercent: percent.nullable() }))
    .min(1)
    .refine((p) => p.at(-1)!.cumulativePercent === 100, 'The last instalment must reach 100%')
    .refine((p) => p.every((s, i) => i === 0 || s.cumulativePercent > p[i - 1]!.cumulativePercent), 'Percentages must increase')
    .default([
      { label: 'Initial payment', cumulativePercent: 10, daysAfterBilling: 14, termPercent: null },
      { label: 'Second payment', cumulativePercent: 50, daysAfterBilling: null, termPercent: 50 },
      { label: 'Final payment', cumulativePercent: 100, daysAfterBilling: null, termPercent: 90 },
    ]),

  'admission.registration_pattern': z.string().regex(/\{SEQ:\d+\}/).default('LH/{YYYY}/{SEQ:4}'),
  'admission.min_years_o_level': z.number().int().min(0).default(5),
  'admission.min_years_a_level': z.number().int().min(0).default(1),
  /** The papers each kind of learner must send. The S6 slip is added for a private candidate who finished A-Level. */
  'admission.documents': z
    .object({ PRIMARY: documents, SECONDARY: documents, PRIVATE_CANDIDATE: documents, PROFESSIONAL: documents })
    .default({ PRIMARY: ['PASSPORT_PHOTO'], SECONDARY: ['PASSPORT_PHOTO'], PRIVATE_CANDIDATE: ['NATIONAL_ID', 'PASSPORT_PHOTO', 'O_LEVEL_RESULT'], PROFESSIONAL: ['PASSPORT_PHOTO'] }),
  'admission.max_file_mb': z.number().min(1).max(25).default(10),

  'video.min_minutes': z.number().min(0).default(30),
  'video.max_minutes': z.number().min(1).default(60),
  /** Which of the two ways the form for a new video offers first. Both always work. */
  'video.first_choice': z.enum(['YOUTUBE', 'UPLOAD']).default('YOUTUBE'),
  /** The best picture kept for an uploaded video, in lines. A lower number needs less storage. */
  'video.max_quality': z.union([z.literal(360), z.literal(480), z.literal(720)]).default(720),
  /** The file the teacher sent is no longer needed after it is converted. */
  'video.keep_original': z.boolean().default(true),

  /** The owner's prices of 21 December 2026 for one block of a personal session. */
  'sessions.prices': z
    .object({ PRIMARY: francs, SECONDARY: francs, PRIVATE_CANDIDATE: francs, PROFESSIONAL: francs })
    .default({ PRIMARY: 5_000, SECONDARY: 5_000, PRIVATE_CANDIDATE: 5_000, PROFESSIONAL: 10_000 }),
  'sessions.block_hours': z.number().int().min(1).max(8).default(2),
  /** Time the teacher needs to answer, and the accountant to confirm the payment. */
  'sessions.notice_hours': z.number().int().min(0).max(168).default(24),
  'sessions.pay_first': z.boolean().default(true),

  'assessment.pass_mark': percent.default(50),
  'assessment.extra_attempts': z.number().int().min(0).max(10).default(3),
  'integrity.warning_limit': z.number().int().min(0).default(4),

  'reports.grades': z.array(z.object({ grade: z.string(), from: percent })).nullable().default(null),
  'reports.weights': z
    .object({ QUIZ: percent, CHAPTER_TEST: percent, ASSIGNMENT: percent, MIDTERM: percent, END_OF_TERM: percent })
    .refine((w) => Math.abs(Object.values(w).reduce((a, b) => a + b, 0) - 100) < 0.001, 'Weights must add up to 100')
    .nullable()
    .default(null),
  /** Which attempt counts on a report when an assessment was taken more than once. */
  'reports.attempt': z.enum(['BEST', 'LATEST']).default('BEST'),
  'reports.show_position': z.boolean().default(false),

  /** Address of a Jitsi-compatible video server, such as https://meet.example.rw. */
  'meetings.server': z.url({ protocol: /^https$/ }).nullable().default(null),

  'attendance.alert_absences': z.number().int().min(1).default(3),
  'reminders.lesson_minutes': z.number().int().min(5).max(1440).default(60),
  'security.require_mfa': z.boolean().default(true),
  'roles.permissions': z.record(z.string(), z.array(z.string())).default({}),
} as const;

export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = z.output<(typeof SETTINGS)[K]>;
export const isSettingKey = (key: string): key is SettingKey => Object.hasOwn(SETTINGS, key);

/** Keys anyone may read, used by the public website and student pages. */
export const PUBLIC_SETTINGS: SettingKey[] = [
  'institution.name', 'institution.email', 'institution.phones', 'institution.address', 'sessions.prices', 'sessions.block_hours', 'admission.documents', 'video.first_choice',
];

@Injectable()
export class Settings {
  private cache: { at: number; rows: Map<string, unknown> } | null = null;

  constructor(private readonly db: Db) {
    onShared('settings', () => { this.cache = null; });
  }

  async get<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
    if (!this.cache || Date.now() - this.cache.at > 10_000) {
      const rows = await this.db.setting.findMany();
      this.cache = { at: Date.now(), rows: new Map(rows.map((r) => [r.key, r.value])) };
    }
    return SETTINGS[key].parse(this.cache.rows.has(key) ? this.cache.rows.get(key) : undefined) as SettingValue<K>;
  }

  async all(keys = Object.keys(SETTINGS) as SettingKey[]): Promise<Record<string, unknown>> {
    const out: Record<string, unknown> = {};
    for (const key of keys) out[key] = await this.get(key);
    return out;
  }

  forget(): void {
    this.cache = null;
    share('settings');
  }
}
