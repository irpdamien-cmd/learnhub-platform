export type Learner = 'PRIMARY' | 'SECONDARY' | 'PRIVATE_CANDIDATE' | 'PROFESSIONAL';
export interface Fee { schoolKind: 'OWN' | 'PARTNER'; learnerType: Learner | null; combinationId: string | null; code: string; label: string; amount: number; frequency: 'ONCE' | 'PER_TERM' }

export const LEARNERS: [type: Learner, name: string, about: string][] = [
  ['PRIMARY', 'Primary student', 'P1 to P6'],
  ['SECONDARY', 'Secondary student', 'I attend a secondary school'],
  ['PRIVATE_CANDIDATE', 'Private candidate', 'I will sit the national exam on my own'],
  ['PROFESSIONAL', 'Professional', 'I want a course such as GeoAI, CPA or AutoCAD'],
];
const KINDS: Record<Learner, string[]> = { PRIMARY: ['PRIMARY'], SECONDARY: ['O_LEVEL', 'A_LEVEL', 'TVET'], PRIVATE_CANDIDATE: ['O_LEVEL', 'A_LEVEL', 'TVET'], PROFESSIONAL: ['PROFESSIONAL'] };
export const fits = (type: string | null | undefined, kind: string) => !!type && (KINDS[type as Learner]?.includes(kind) ?? false);
/** The kind of learner a course is for, when only one kind can take it. */
export const onlyFor = (kind: string): Learner | null => (kind === 'PRIMARY' || kind === 'PROFESSIONAL' ? kind : null);

export const francs = (n: number) => `${n.toLocaleString('en-US').replace(/,/g, '\u202f')} RWF`;
export const often = (f: Fee) => `${francs(f.amount)} ${f.frequency === 'ONCE' ? 'once' : 'each term'}`;

/** The LearnHub school's prices for one course. Prices of the course itself come in place of the usual ones. */
export function pricesOf(fees: Fee[], type: Learner, combinationId?: string): Fee[] {
  const course = fees.filter((f) => f.schoolKind === 'OWN' && combinationId && f.combinationId === combinationId);
  if (type === 'PROFESSIONAL' && !course.length) return [];
  return [...course, ...fees.filter((f) => f.schoolKind === 'OWN' && !f.combinationId && f.learnerType === type && !course.some((c) => c.code === f.code))];
}

/** One sentence with what a course costs. */
export function priceLine(fees: Fee[], course: { id: string; kind: string }): string {
  const type = onlyFor(course.kind);
  if (type) {
    const list = pricesOf(fees, type, course.id);
    return list.length ? `${list.map((f) => `${f.label}: ${often(f)}`).join('. ')}.` : 'Write to us for the price of this course.';
  }
  const term = (t: Learner) => pricesOf(fees, t, course.id).find((f) => f.frequency === 'PER_TERM');
  const [s, p] = [term('SECONDARY'), term('PRIVATE_CANDIDATE')];
  return s && p ? `${francs(s.amount)} each term for secondary students, ${francs(p.amount)} for private candidates.` : '';
}
