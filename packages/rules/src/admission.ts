/** Admission checks. They advise the officer, who makes the decision. */

export interface EligibilityPolicy {
  /** NESA 2025/26 section 4.1 says 5. LearnHub's 2025 parent letter says 3. */
  minYearsSinceOLevel: number;
  /** LearnHub's 2025 parent letter says 1. NESA states no waiting period. */
  minYearsSinceALevel: number;
}

export const DEFAULT_POLICY: EligibilityPolicy = { minYearsSinceOLevel: 5, minYearsSinceALevel: 1 };

export interface ApplicantFacts {
  /** Given for private candidates only. Nobody else registers with NESA through LearnHub. */
  exam?: {
    /** Calendar year in which the school year ended, for example 2021 for 2020/2021. */
    oLevelYear?: number;
    aLevelYear?: number;
    /** Calendar year of the national examination being prepared for. */
    examYear: number;
  };
  combinationOpen: boolean;
  suppliedDocuments: string[];
  requiredDocuments: string[];
}

export interface EligibilityResult {
  eligible: boolean;
  problems: string[];
}

export function checkEligibility(a: ApplicantFacts, policy = DEFAULT_POLICY): EligibilityResult {
  const problems: string[] = [];

  if (!a.exam) {
    // No national examination, so no waiting period.
  } else if (a.exam.aLevelYear !== undefined) {
    const years = a.exam.examYear - a.exam.aLevelYear;
    if (years < policy.minYearsSinceALevel) {
      problems.push(`A-Level was completed ${years} year(s) before the examination; ${policy.minYearsSinceALevel} required`);
    }
  } else if (a.exam.oLevelYear !== undefined) {
    const years = a.exam.examYear - a.exam.oLevelYear;
    if (years < policy.minYearsSinceOLevel) {
      problems.push(`O-Level was completed ${years} year(s) before the examination; ${policy.minYearsSinceOLevel} required`);
    }
  } else {
    problems.push('No O-Level or A-Level completion year was given');
  }

  if (!a.combinationOpen) problems.push('The chosen course is not open for applications');

  for (const doc of a.requiredDocuments) {
    if (!a.suppliedDocuments.includes(doc)) problems.push(`Missing document: ${doc}`);
  }
  return { eligible: problems.length === 0, problems };
}

/** Both conditions are needed before a registration number may be issued. */
export function mayIssueRegistrationNumber(input: {
  approved: boolean;
  verifiedPaid: number;
  requiredInitialPayment: number;
}): boolean {
  return input.approved && input.requiredInitialPayment > 0 && input.verifiedPaid >= input.requiredInitialPayment;
}

/**
 * Formats a number from a pattern set by the institution, such as "LH/{YYYY}/{SEQ:4}".
 * The sequence itself comes from the database, which guarantees it is unique.
 */
export function formatRegistrationNumber(pattern: string, year: number, sequence: number): string {
  if (!Number.isSafeInteger(sequence) || sequence < 1) throw new RangeError('Sequence must start at 1');
  if (!/\{SEQ:\d+\}/.test(pattern)) throw new Error('Pattern must contain {SEQ:n}');
  return pattern
    .replace('{YYYY}', String(year))
    .replace(/\{SEQ:(\d+)\}/, (_, width: string) => String(sequence).padStart(Number(width), '0'));
}
