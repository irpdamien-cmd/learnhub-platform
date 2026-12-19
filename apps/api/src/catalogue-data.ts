import { loadAgreements } from './agreements.js';
import type { Db } from './common.js';

/** LearnHub's catalogue, taken from its own documents and the NESA/DG/423/2026 registration list. */
export const SUBJECTS: [code: string, name: string][] = [
  ['MATH001', 'Mathematics'], ['CHEM002', 'Chemistry'], ['BIO003', 'Biology'], ['PHY004', 'Physics'], ['GEO005', 'Geography'], ['ECO006', 'Economics'],
  ['HIST007', 'History'], ['LITE008', 'Literature in English'], ['KINY009', 'Kinyarwanda'], ['KISW010', 'Kiswahili'], ['FREN011', 'French'], ['ENG012', 'English'],
];

const NOT_LISTED = "This course is not on NESA's published 2025/2026 list for private candidates. Please ask us how you will be registered for the national examination before you pay.";
const CHANGED = (nesa: string) => `NESA's 2025/2026 list has no combination with exactly these subjects. The nearest is ${nesa}. Please ask us how you will be registered for the national examination before you pay.`;

export const COMBINATIONS: { code: string; name: string; kind: 'A_LEVEL' | 'TVET'; nesaCode: string | null; notice: string | null; subjects: string[] }[] = [
  { code: 'MCB', name: 'Mathematics, Chemistry, Biology', kind: 'A_LEVEL', nesaCode: 'MCB', notice: null, subjects: ['MATH001', 'CHEM002', 'BIO003'] },
  { code: 'PCM', name: 'Physics, Chemistry, Mathematics', kind: 'A_LEVEL', nesaCode: 'MPC', notice: null, subjects: ['PHY004', 'CHEM002', 'MATH001'] },
  { code: 'MPG', name: 'Mathematics, Physics, Geography', kind: 'A_LEVEL', nesaCode: 'MPG', notice: null, subjects: ['MATH001', 'PHY004', 'GEO005'] },
  { code: 'PCB', name: 'Physics, Chemistry, Biology', kind: 'A_LEVEL', nesaCode: 'PCB', notice: null, subjects: ['PHY004', 'CHEM002', 'BIO003'] },
  { code: 'MEG', name: 'Mathematics, Economics, Geography', kind: 'A_LEVEL', nesaCode: 'MEG', notice: null, subjects: ['MATH001', 'ECO006', 'GEO005'] },
  { code: 'BCG', name: 'Biology, Chemistry, Geography', kind: 'A_LEVEL', nesaCode: null, notice: NOT_LISTED, subjects: ['BIO003', 'CHEM002', 'GEO005'] },
  { code: 'MCE', name: 'Mathematics, Chemistry, Economics', kind: 'A_LEVEL', nesaCode: null, notice: CHANGED('MCE, which is Mathematics, Computer Science and Economics'), subjects: ['MATH001', 'CHEM002', 'ECO006'] },
  { code: 'HEGL', name: 'History, Economics, Geography, Literature', kind: 'A_LEVEL', nesaCode: null, notice: CHANGED('HGL: History, Geography, Literature'), subjects: ['HIST007', 'ECO006', 'GEO005', 'LITE008'] },
  { code: 'HEL', name: 'History, Economics, Literature', kind: 'A_LEVEL', nesaCode: null, notice: CHANGED('HGL: History, Geography, Literature'), subjects: ['HIST007', 'ECO006', 'LITE008'] },
  { code: 'LKK', name: 'Literature, Kinyarwanda, Kiswahili', kind: 'A_LEVEL', nesaCode: null, notice: CHANGED('LFK: Literature, French, Kinyarwanda'), subjects: ['LITE008', 'KINY009', 'KISW010'] },
  { code: 'FEK', name: 'French, English, Kinyarwanda', kind: 'A_LEVEL', nesaCode: null, notice: CHANGED('LFK: Literature, French, Kinyarwanda'), subjects: ['FREN011', 'ENG012', 'KINY009'] },
  { code: 'LEG', name: 'Literature, Economics, Geography', kind: 'A_LEVEL', nesaCode: null, notice: CHANGED('HGL: History, Geography, Literature'), subjects: ['LITE008', 'ECO006', 'GEO005'] },
  { code: 'TOR', name: 'Tourism', kind: 'TVET', nesaCode: 'TOR', notice: null, subjects: [] },
  { code: 'CUL', name: 'Culinary Art', kind: 'TVET', nesaCode: null, notice: CHANGED('FBO: Food and Beverage Operations'), subjects: [] },
  { code: 'PLT', name: 'Plumbing', kind: 'TVET', nesaCode: 'PLT', notice: null, subjects: [] },
  { code: 'NIT', name: 'Networking', kind: 'TVET', nesaCode: 'NIT', notice: null, subjects: [] },
  { code: 'ACC', name: 'Accounting', kind: 'TVET', nesaCode: 'ACC', notice: null, subjects: [] },
];

/** The owner's prices of 18 December 2026, in francs. */
export const FEES = [
  { schoolKind: 'OWN', code: 'REGISTRATION', label: 'Registration fee', amount: 10_000, frequency: 'ONCE' },
  { schoolKind: 'OWN', code: 'TERM', label: 'School fees', amount: 100_000, frequency: 'PER_TERM' },
  { schoolKind: 'PARTNER', code: 'REGISTRATION', label: 'Registration fee', amount: 10_000, frequency: 'ONCE' },
  { schoolKind: 'PARTNER', code: 'TERM', label: 'LearnHub system fee', amount: 40_000, frequency: 'PER_TERM' },
] as const;

/** Adds what is missing. Changes an administrator made later are kept. */
export async function loadCatalogue(db: Db): Promise<void> {
  for (const [code, name] of SUBJECTS) await db.subject.upsert({ where: { code }, create: { code, name }, update: {} });
  const ids = new Map((await db.subject.findMany()).map((s) => [s.code, s.id]));
  for (const { subjects, ...c } of COMBINATIONS) {
    if (await db.combination.findUnique({ where: { code: c.code } })) continue;
    await db.combination.create({ data: { ...c, months: 12, open: true, subjects: { create: subjects.map((s) => ({ subjectId: ids.get(s)! })) } } });
  }
  await db.school.upsert({ where: { code: 'LEARNHUB' }, create: { code: 'LEARNHUB', name: 'LearnHub', kind: 'OWN', district: 'Kicukiro' }, update: {} });
  await loadAgreements(db);
}
