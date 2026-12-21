import { loadAgreements } from './agreements.js';
import type { Db } from './common.js';

const PRIMARY = [
  ['KIN', 'Kinyarwanda'], ['ENG', 'English'], ['FRE', 'French'], ['MAT', 'Mathematics'], ['SET', 'Science and Elementary Technology'],
  ['SRS', 'Social and Religious Studies'], ['CA', 'Creative Arts'], ['PES', 'Physical Education and Sports'],
] as const;
/** From https://icparwanda.com/revamped-cpa-syllabus/ on 21 December 2026. */
const CPA = [
  ['FA1.1', 'Financial Accounting'], ['MA1.2', 'Management Accounting'], ['TA1.3', 'Taxation'], ['AA1.4', 'Audit and Assurance'],
  ['LG2.1', 'Ethics, Law and Governance'], ['DF2.2', 'Digital Finance'], ['FM2.3', 'Financial Management'], ['FR2.4', 'Financial Reporting'], ['AT2.5', 'Advanced Taxation'],
  ['AA3.1', 'Advanced Audit and Assurance'], ['SM3.2', 'Strategic Management'], ['FR3.3', 'Advanced Financial Reporting'], ['FM3.4', 'Advanced Public Financial Management'],
  ['MP3.5', 'Managing Performance in the Public Sector'], ['BP3.6', 'Managing Business Performance'], ['FM3.7', 'Advanced Financial Management'],
  ['PC4.1', 'Test of Professional Competence, Public Sector'], ['PC4.2', 'Test of Professional Competence, Private Sector'],
] as const;

/** LearnHub's catalogue, taken from its own documents and the NESA/DG/423/2026 registration list. */
export const SUBJECTS: [code: string, name: string][] = [
  ['MATH001', 'Mathematics'], ['CHEM002', 'Chemistry'], ['BIO003', 'Biology'], ['PHY004', 'Physics'], ['GEO005', 'Geography'], ['ECO006', 'Economics'],
  ['HIST007', 'History'], ['LITE008', 'Literature in English'], ['KINY009', 'Kinyarwanda'], ['KISW010', 'Kiswahili'], ['FREN011', 'French'], ['ENG012', 'English'],
  // Primary subjects of the REB curriculum. Every class has its own, because its lessons are its own.
  ...[1, 2, 3, 4, 5, 6].flatMap((p) => PRIMARY.map(([code, name]): [string, string] => [`${code}${p}01`, `P${p} ${name}`])),
  ['GEOAI101', 'GeoAI'], ['GRC101', 'Greenhouse construction'], ['ACAD101', 'AutoCAD'],
  // Papers of the CPA(R) syllabus, with the numbers ICPAR gives them.
  ...CPA.map(([paper, name]): [string, string] => [`CPA0${paper.replace(/\D/g, '')}`, `${paper} ${name}`]),
];

const NOT_LISTED = "This course is not on NESA's published 2025/2026 list for private candidates. Please ask us how you will be registered for the national examination before you pay.";
const CHANGED = (nesa: string) => `NESA's 2025/2026 list has no combination with exactly these subjects. The nearest is ${nesa}. Please ask us how you will be registered for the national examination before you pay.`;

export const COMBINATIONS: { code: string; name: string; kind: 'A_LEVEL' | 'TVET' | 'PRIMARY' | 'PROFESSIONAL'; nesaCode: string | null; notice: string | null; subjects: string[] }[] = [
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
  { code: 'GEOAI', name: 'GeoAI', kind: 'PROFESSIONAL', nesaCode: null, notice: null, subjects: ['GEOAI101'] },
  { code: 'GREENHOUSE', name: 'Greenhouse construction', kind: 'PROFESSIONAL', nesaCode: null, notice: null, subjects: ['GRC101'] },
  { code: 'CPA', name: 'Certified Public Accountant, CPA(R)', kind: 'PROFESSIONAL', nesaCode: null, notice: 'LearnHub prepares you for the CPA papers. ICPAR registers the candidates, sets the exams and gives the certificate, and it has its own fees.', subjects: CPA.map(([paper]) => `CPA0${paper.replace(/\D/g, '')}`) },
  { code: 'AUTOCAD', name: 'AutoCAD', kind: 'PROFESSIONAL', nesaCode: null, notice: null, subjects: ['ACAD101'] },
  ...[1, 2, 3, 4, 5, 6].map((p) => ({ code: `P${p}`, name: `Primary ${p}`, kind: 'PRIMARY' as const, nesaCode: null, notice: null, subjects: PRIMARY.map(([code]) => `${code}${p}01`) })),
];

/** The owner's prices of 21 December 2026, in francs. A professional course has none until the Main Administrator sets it. */
export const FEES = [
  { schoolKind: 'OWN', learnerType: 'PRIVATE_CANDIDATE', code: 'REGISTRATION', label: 'Registration fee', amount: 10_000, frequency: 'ONCE' },
  { schoolKind: 'OWN', learnerType: 'PRIVATE_CANDIDATE', code: 'TERM', label: 'School fees', amount: 100_000, frequency: 'PER_TERM' },
  { schoolKind: 'OWN', learnerType: 'SECONDARY', code: 'REGISTRATION', label: 'Registration fee', amount: 5_000, frequency: 'ONCE' },
  { schoolKind: 'OWN', learnerType: 'SECONDARY', code: 'TERM', label: 'School fees', amount: 30_000, frequency: 'PER_TERM' },
  { schoolKind: 'OWN', learnerType: 'PRIMARY', code: 'REGISTRATION', label: 'Registration fee', amount: 5_000, frequency: 'ONCE' },
  { schoolKind: 'OWN', learnerType: 'PRIMARY', code: 'TERM', label: 'School fees', amount: 25_000, frequency: 'PER_TERM' },
  { schoolKind: 'PARTNER', code: 'REGISTRATION', label: 'Registration fee', amount: 10_000, frequency: 'ONCE' },
  { schoolKind: 'PARTNER', code: 'TERM', label: 'LearnHub system fee', amount: 40_000, frequency: 'PER_TERM' },
] as const;

/** Adds what is missing. Changes an administrator made later are kept. */
export async function loadCatalogue(db: Db): Promise<void> {
  for (const [code, name] of SUBJECTS) await db.subject.upsert({ where: { code }, create: { code, name }, update: {} });
  const ids = new Map((await db.subject.findMany()).map((s) => [s.code, s.id]));
  for (const { subjects, ...c } of COMBINATIONS) {
    if (await db.combination.findUnique({ where: { code: c.code } })) continue;
    await db.combination.create({ data: { ...c, months: c.kind === 'PROFESSIONAL' ? null : 12, open: true, subjects: { create: subjects.map((s) => ({ subjectId: ids.get(s)! })) } } });
  }
  await db.school.upsert({ where: { code: 'LEARNHUB' }, create: { code: 'LEARNHUB', name: 'LearnHub', kind: 'OWN', district: 'Kicukiro' }, update: {} });
  await loadAgreements(db);
}
