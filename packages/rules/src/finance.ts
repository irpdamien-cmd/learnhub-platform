/** Fee and payment rules. All amounts are whole Rwandan francs. */

export type LedgerKind = 'CHARGE' | 'PAYMENT' | 'REVERSAL' | 'REFUND' | 'DISCOUNT';

/**
 * CHARGE and REFUND raise what the student owes; PAYMENT and DISCOUNT lower it.
 * A REVERSAL cancels one earlier entry, named by `reversesId`.
 */
export interface LedgerEntry {
  id: string;
  kind: LedgerKind;
  amount: number;
  reversesId?: string;
}

export interface Instalment {
  label: string;
  /** Share of total fees that must be paid in total by `dueOn`, 1 to 100. */
  cumulativePercent: number;
  /** ISO date, Africa/Kigali. The payment is on time up to the end of this day. */
  dueOn: string;
}

export interface AccountStatus {
  totalFees: number;
  paid: number;
  balance: number;
  next: { label: string; amountDue: number; dueOn: string } | null;
  overdue: boolean;
  overdueAmount: number;
  cleared: boolean;
}

function assertFrancs(amount: number): void {
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new RangeError('Amount must be a positive whole number of francs');
  }
}

/** Rejects invalid plans when an administrator saves them. */
export function validatePlan(plan: Instalment[]): void {
  if (plan.length === 0) throw new RangeError('A payment plan needs at least one instalment');
  plan.forEach((step, i) => {
    if (!(step.cumulativePercent > 0 && step.cumulativePercent <= 100)) {
      throw new RangeError(`${step.label}: percentage must be between 1 and 100`);
    }
    const previous = plan[i - 1];
    if (previous && step.cumulativePercent <= previous.cumulativePercent) {
      throw new RangeError(`${step.label}: percentage must be higher than the previous instalment`);
    }
    if (previous && step.dueOn < previous.dueOn) {
      throw new RangeError(`${step.label}: due date is before the previous instalment`);
    }
  });
  if (plan[plan.length - 1]!.cumulativePercent !== 100) {
    throw new RangeError('The last instalment must reach 100%');
  }
}

export function totals(entries: LedgerEntry[]): { totalFees: number; paid: number } {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const reversed = new Set<string>();
  for (const e of entries) {
    assertFrancs(e.amount);
    if (e.kind !== 'REVERSAL') continue;
    const target = e.reversesId ? byId.get(e.reversesId) : undefined;
    if (!target || target.kind === 'REVERSAL') throw new Error(`Reversal ${e.id} has no valid target`);
    if (target.amount !== e.amount) throw new Error(`Reversal ${e.id} must match the original amount`);
    if (reversed.has(target.id)) throw new Error(`Entry ${target.id} is already reversed`);
    reversed.add(target.id);
  }
  let totalFees = 0;
  let paid = 0;
  for (const e of entries) {
    if (reversed.has(e.id)) continue;
    if (e.kind === 'CHARGE') totalFees += e.amount;
    if (e.kind === 'DISCOUNT') totalFees -= e.amount;
    if (e.kind === 'PAYMENT') paid += e.amount;
    if (e.kind === 'REFUND') paid -= e.amount;
  }
  return { totalFees, paid };
}

/** Rounded up, so a student is never told an amount that falls short of the rule. */
export function requiredBy(totalFees: number, cumulativePercent: number): number {
  return Math.ceil((totalFees * cumulativePercent) / 100);
}

/** `today` is the ISO date in Africa/Kigali. */
export function accountStatus(entries: LedgerEntry[], plan: Instalment[], today: string): AccountStatus {
  validatePlan(plan);
  const { totalFees, paid } = totals(entries);
  const charged = totalFees > 0;
  let next: AccountStatus['next'] = null;
  let overdueAmount = 0;
  for (const step of plan) {
    const shortfall = requiredBy(totalFees, step.cumulativePercent) - paid;
    if (shortfall <= 0) continue;
    next ??= { label: step.label, amountDue: shortfall, dueOn: step.dueOn };
    if (step.dueOn < today) overdueAmount = shortfall;
  }
  return {
    totalFees,
    paid,
    balance: totalFees - paid,
    next,
    overdue: overdueAmount > 0,
    overdueAmount,
    // An account with no fees recorded is not "cleared": it has not been billed yet.
    cleared: charged && paid >= totalFees,
  };
}
