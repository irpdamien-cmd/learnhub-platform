import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkEligibility, formatRegistrationNumber, mayIssueRegistrationNumber } from '../src/admission.ts';
import { latestAndBest, markAnswer, retakeState, totalAttempt, type AttemptResult } from '../src/assessment.ts';
import { accountStatus, totals, validatePlan, type Instalment, type LedgerEntry } from '../src/finance.ts';
import { findConflicts, type Lesson } from '../src/timetable.ts';

const plan: Instalment[] = [
  { label: 'Initial', cumulativePercent: 10, dueOn: '2027-01-15' },
  { label: 'Second', cumulativePercent: 50, dueOn: '2027-03-31' },
  { label: 'Final', cumulativePercent: 100, dueOn: '2027-06-30' },
];
const fees: LedgerEntry = { id: 'c1', kind: 'CHARGE', amount: 117_000 };
const pay = (id: string, amount: number): LedgerEntry => ({ id, kind: 'PAYMENT', amount });

test('a new account owes 10% first', () => {
  const s = accountStatus([fees], plan, '2027-01-10');
  assert.deepEqual(s.next, { label: 'Initial', amountDue: 11_700, dueOn: '2027-01-15' });
  assert.equal(s.overdue, false);
});

test('payment is on time on the due date and overdue the day after', () => {
  assert.equal(accountStatus([fees], plan, '2027-01-15').overdue, false);
  assert.equal(accountStatus([fees], plan, '2027-01-16').overdueAmount, 11_700);
});

test('the second instalment is cumulative', () => {
  assert.equal(accountStatus([fees, pay('p1', 11_700)], plan, '2027-02-01').next?.amountDue, 46_800);
});

test('full payment clears the account', () => {
  const s = accountStatus([fees, pay('p1', 117_000)], plan, '2027-07-01');
  assert.deepEqual([s.cleared, s.balance, s.next, s.overdue], [true, 0, null, false]);
});

test('an account with no fees recorded is not cleared', () => {
  assert.equal(accountStatus([], plan, '2027-01-01').cleared, false);
});

test('a reversal restores the balance and cannot be repeated or altered', () => {
  const reversal: LedgerEntry = { id: 'r1', kind: 'REVERSAL', amount: 11_700, reversesId: 'p1' };
  const base = [fees, pay('p1', 11_700), reversal];
  assert.deepEqual(totals(base), { totalFees: 117_000, paid: 0 });
  assert.throws(() => totals([...base, { ...reversal, id: 'r2' }]), /already reversed/);
  assert.throws(() => totals([fees, pay('p1', 11_700), { ...reversal, amount: 1 }]), /original amount/);
});

test('invalid amounts and plans are rejected', () => {
  assert.throws(() => totals([pay('p1', 0.5)]), RangeError);
  assert.throws(() => validatePlan(plan.slice(0, 2)), /100%/);
});

const applicant = {
  combinationOpen: true,
  requiredDocuments: ['NATIONAL_ID'],
  suppliedDocuments: ['NATIONAL_ID'],
};

test('O-Level holders need five years by default', () => {
  assert.equal(checkEligibility({ ...applicant, exam: { examYear: 2027, oLevelYear: 2022 } }).eligible, true);
  assert.equal(checkEligibility({ ...applicant, exam: { examYear: 2027, oLevelYear: 2023 } }).eligible, false);
  assert.equal(checkEligibility(applicant).eligible, true, 'nobody else waits');
});

test('a previous A-Level candidate is judged on the A-Level year', () => {
  assert.equal(checkEligibility({ ...applicant, exam: { examYear: 2027, oLevelYear: 2023, aLevelYear: 2026 } }).eligible, true);
});

test('closed combinations and missing documents are reported', () => {
  const r = checkEligibility({ ...applicant, exam: { examYear: 2027, oLevelYear: 2015 }, combinationOpen: false, suppliedDocuments: [] });
  assert.equal(r.problems.length, 2);
});

test('a registration number needs approval and payment', () => {
  const rule = { approved: true, verifiedPaid: 11_700, requiredInitialPayment: 11_700 };
  assert.equal(mayIssueRegistrationNumber(rule), true);
  assert.equal(mayIssueRegistrationNumber({ ...rule, approved: false }), false);
  assert.equal(mayIssueRegistrationNumber({ ...rule, verifiedPaid: 11_699 }), false);
  assert.equal(formatRegistrationNumber('LH/{YYYY}/{SEQ:4}', 2027, 12), 'LH/2027/0012');
});

test('objective questions are marked', () => {
  const m = (key: Parameters<typeof markAnswer>[0]['key'], answer: unknown) => markAnswer({ key, answer, maxMarks: 4 }).marks;
  assert.equal(m({ type: 'MULTIPLE_CHOICE', correct: 'b' }, 'b'), 4);
  assert.equal(m({ type: 'TRUE_FALSE', correct: false }, false), 4);
  assert.equal(m({ type: 'SHORT_ANSWER', accepted: ['Lake Kivu'] }, '  lake   KIVU '), 4);
  assert.equal(m({ type: 'FILL_BLANKS', blanks: [['CO2'], ['water', 'H2O']] }, ['co2', 'oxygen']), 2);
  assert.equal(m({ type: 'MATCHING', pairs: { a: '1', b: '2' } }, { a: '1', b: '1' }), 2);
  assert.equal(m({ type: 'NUMERICAL', value: 3.5, tolerance: 0 }, '3,5'), 4);
  assert.equal(m({ type: 'NUMERICAL', value: 0.3, tolerance: 0 }, 0.1 + 0.2), 4);
  assert.equal(m({ type: 'NUMERICAL', value: 1500, tolerance: 0 }, '1500abc'), 0);
});

test('ticking every box earns no partial credit', () => {
  const key = { type: 'MULTI_SELECT', correct: ['a', 'b'], partialCredit: true } as const;
  const mark = (answer: string[]) => markAnswer({ key: { ...key, correct: [...key.correct] }, answer, maxMarks: 4 }).marks;
  assert.equal(mark(['a', 'b', 'c', 'd']), 0);
  assert.equal(mark(['a']), 2);
  assert.equal(mark(['a', 'b']), 4);
});

test('a blank answer is not penalised, a wrong one is if authorised', () => {
  const key = { type: 'MULTIPLE_CHOICE', correct: 'b' } as const;
  assert.equal(markAnswer({ key, answer: '', maxMarks: 4, penalty: 1 }).marks, 0);
  assert.equal(markAnswer({ key, answer: 'a', maxMarks: 4, penalty: 1 }).marks, -1);
});

test('an essay keeps the attempt pending', () => {
  const essay = markAnswer({ key: { type: 'ESSAY' }, answer: 'Text', maxMarks: 10 });
  assert.equal(totalAttempt([{ ...essay, maxMarks: 10 }], 50).status, 'PENDING_GRADING');
});

test('49.996% does not pass', () => {
  const r = totalAttempt([{ marks: 1249.9, maxMarks: 2500 }], 50);
  assert.deepEqual([r.percentage, r.passed], [50, false]);
});

const graded = (percentage: number): AttemptResult => ({
  status: 'GRADED', marks: percentage, maxMarks: 100, percentage, passed: percentage >= 50,
});

test('three further attempts are allowed, then remedial work', () => {
  assert.deepEqual(retakeState([graded(30)]), { state: 'MAY_ATTEMPT', attemptsLeft: 3 });
  assert.equal(retakeState([30, 45, 40, 20].map(graded)).state, 'REMEDIAL');
  assert.equal(retakeState([30, 60].map(graded)).state, 'PASSED');
  assert.deepEqual(latestAndBest([30, 45, 40].map(graded)), { latest: 40, best: 45 });
});

const lesson = (id: string, over: Partial<Lesson> = {}): Lesson => ({
  id, teacherId: 't1', classId: 'c1', day: 1, start: 480, end: 540, ...over,
});
const free = new Map(['t1', 't2'].map((t) => [t, [{ day: 1, start: 480, end: 540 }, { day: 1, start: 540, end: 720 }]]));

test('double bookings are found', () => {
  const found = findConflicts([lesson('a'), lesson('b', { start: 510, end: 570 })], free);
  assert.deepEqual(found.map((c) => c.kind), ['TEACHER_BUSY', 'CLASS_BUSY']);
});

test('back-to-back lessons and different classes do not conflict', () => {
  const lessons = [lesson('a'), lesson('b', { start: 540, end: 600 }), lesson('c', { teacherId: 't2', classId: 'c2' })];
  assert.deepEqual(findConflicts(lessons, free), []);
});

test('a lesson outside availability is flagged', () => {
  assert.equal(findConflicts([lesson('a', { start: 700, end: 760 })], free)[0]?.kind, 'TEACHER_UNAVAILABLE');
});
