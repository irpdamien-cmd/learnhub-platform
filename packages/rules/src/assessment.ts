/**
 * Marking rules. This module runs on the server only: it receives answer keys,
 * which must never reach a student's browser or phone.
 */

export type AnswerKey =
  | { type: 'MULTIPLE_CHOICE'; correct: string }
  | { type: 'TRUE_FALSE'; correct: boolean }
  | { type: 'MULTI_SELECT'; correct: string[]; partialCredit: boolean }
  | { type: 'SHORT_ANSWER'; accepted: string[] }
  | { type: 'FILL_BLANKS'; blanks: string[][] }
  | { type: 'MATCHING'; pairs: Record<string, string> }
  | { type: 'NUMERICAL'; value: number; tolerance: number }
  | { type: 'ESSAY' };

export interface MarkInput {
  key: AnswerKey;
  answer: unknown;
  maxMarks: number;
  /** Marks removed for a wrong objective answer. Zero unless authorised. */
  penalty?: number;
}

/** `marks` is null when a teacher has to grade the answer. */
export interface MarkResult {
  marks: number | null;
  correct: boolean | null;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function normalise(text: unknown): string {
  return typeof text === 'string'
    ? text.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en')
    : '';
}

function isBlank(answer: unknown): boolean {
  if (answer === null || answer === undefined) return true;
  if (typeof answer === 'string') return answer.trim() === '';
  if (Array.isArray(answer)) return answer.every(isBlank);
  if (typeof answer === 'object') return Object.values(answer).every(isBlank);
  return false;
}

/** Accepts "3,5" as well as "3.5", since both are written in Rwanda. */
export function parseNumber(answer: unknown): number {
  if (typeof answer === 'number') return answer;
  if (typeof answer !== 'string') return NaN;
  const text = answer.trim().replace(/\s/g, '');
  if (!/^[+-]?(\d+([.,]\d+)?|[.,]\d+)(e[+-]?\d+)?$/i.test(text)) return NaN;
  return Number(text.replace(',', '.'));
}

/** Fraction of the question answered correctly, from 0 to 1. */
function score(key: Exclude<AnswerKey, { type: 'ESSAY' }>, answer: unknown): number {
  switch (key.type) {
    case 'MULTIPLE_CHOICE':
    case 'TRUE_FALSE':
      return answer === key.correct ? 1 : 0;
    case 'MULTI_SELECT': {
      if (!Array.isArray(answer) || key.correct.length === 0) return 0;
      const chosen = new Set(answer);
      const right = key.correct.filter((c) => chosen.has(c)).length;
      const wrong = chosen.size - right;
      if (right === key.correct.length && wrong === 0) return 1;
      // Wrong choices cancel right ones, so ticking every box earns nothing extra.
      return key.partialCredit ? Math.max(0, right - wrong) / key.correct.length : 0;
    }
    case 'SHORT_ANSWER':
      return key.accepted.some((a) => normalise(a) === normalise(answer)) ? 1 : 0;
    case 'FILL_BLANKS': {
      if (!Array.isArray(answer) || key.blanks.length === 0) return 0;
      const right = key.blanks.filter((accepted, i) =>
        accepted.some((a) => normalise(a) === normalise(answer[i])),
      ).length;
      return right / key.blanks.length;
    }
    case 'MATCHING': {
      const pairs = Object.entries(key.pairs);
      if (typeof answer !== 'object' || answer === null || pairs.length === 0) return 0;
      const given = answer as Record<string, unknown>;
      return pairs.filter(([left, right]) => Object.hasOwn(given, left) && given[left] === right).length / pairs.length;
    }
    case 'NUMERICAL': {
      const n = parseNumber(answer);
      // The small margin absorbs binary rounding, e.g. 0.3 against 0.1 + 0.2.
      const margin = key.tolerance + Number.EPSILON * Math.max(1, Math.abs(key.value)) * 4;
      return Number.isFinite(n) && Math.abs(n - key.value) <= margin ? 1 : 0;
    }
  }
}

export function markAnswer({ key, answer, maxMarks, penalty = 0 }: MarkInput): MarkResult {
  if (isBlank(answer)) return { marks: 0, correct: false };
  if (key.type === 'ESSAY') return { marks: null, correct: null };
  const fraction = score(key, answer);
  if (fraction === 0) return { marks: penalty > 0 ? -penalty : 0, correct: false };
  return { marks: round2(fraction * maxMarks), correct: fraction === 1 };
}

export interface AttemptResult {
  status: 'PENDING_GRADING' | 'GRADED';
  marks: number;
  maxMarks: number;
  percentage: number | null;
  passed: boolean | null;
}

export function totalAttempt(
  results: { marks: number | null; maxMarks: number }[],
  passMarkPercent: number,
): AttemptResult {
  const maxMarks = results.reduce((sum, r) => sum + r.maxMarks, 0);
  const marks = round2(Math.max(0, results.reduce((sum, r) => sum + (r.marks ?? 0), 0)));
  if (results.some((r) => r.marks === null)) {
    return { status: 'PENDING_GRADING', marks, maxMarks, percentage: null, passed: null };
  }
  const exact = maxMarks > 0 ? (marks / maxMarks) * 100 : 0;
  // Pass or fail uses the exact figure, so 49.996% is not rounded up into a pass.
  return { status: 'GRADED', marks, maxMarks, percentage: round2(exact), passed: maxMarks > 0 && exact >= passMarkPercent };
}

export type RetakeState =
  | { state: 'PASSED' | 'AWAITING_GRADING' | 'REMEDIAL'; attemptsLeft: 0 }
  | { state: 'MAY_ATTEMPT'; attemptsLeft: number };

/** `attempts` is in the order taken. `extraAttempts` is the number allowed after the first. */
export function retakeState(attempts: AttemptResult[], extraAttempts = 3): RetakeState {
  if (attempts.some((a) => a.passed === true)) return { state: 'PASSED', attemptsLeft: 0 };
  if (attempts.some((a) => a.status === 'PENDING_GRADING')) return { state: 'AWAITING_GRADING', attemptsLeft: 0 };
  const left = 1 + extraAttempts - attempts.length;
  return left > 0 ? { state: 'MAY_ATTEMPT', attemptsLeft: left } : { state: 'REMEDIAL', attemptsLeft: 0 };
}

export function latestAndBest(attempts: AttemptResult[]): { latest: number | null; best: number | null } {
  const graded = attempts.flatMap((a) => (a.percentage === null ? [] : [a.percentage]));
  return { latest: graded.at(-1) ?? null, best: graded.length ? Math.max(...graded) : null };
}
