import { existsSync } from 'node:fs';
import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import { ROOT } from './config.js';

const NAVY = '#001F54';
const ORANGE = '#FF7A00';
const GREY = '#5B6475';
const INK = '#111827';
const PALE = '#F3F5FA';
const LINE = '#D5DAE4';
const LOGO = join(ROOT, 'assets', 'logo.jpg');
/** Times New Roman's standard PDF equivalent. Every PDF reader has it. */
export const TIMES = 'Times-Roman';
export const TIMES_BOLD = 'Times-Bold';
const TIMES_ITALIC = 'Times-Italic';
const money = (n: number) => `${n.toLocaleString('en-US').replace(/,/g, ' ')} RWF`;

type Doc = InstanceType<typeof PDFDocument>;
type Pair = [string, string];
/** The full settings object; only the institution.* keys are used. */
export type Institution = Record<string, unknown>;

function finish(doc: Doc): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

const page = () => new PDFDocument({ size: 'A4', margin: 50 });

/** The logo is a round badge on a grey photo background, so only the badge is drawn. */
function badge(doc: Doc, x: number, y: number, size: number): void {
  if (!existsSync(LOGO)) return;
  doc.save().circle(x + size / 2, y + size / 2, size / 2 - size * 0.035).clip();
  doc.image(LOGO, x, y, { width: size });
  doc.restore();
}

/** A navy band with an orange edge, the logo and the school's details. */
function letterhead(doc: Doc, institution: Institution, title: string): void {
  doc.rect(0, 0, 595.28, 8).fill(NAVY).rect(0, 8, 595.28, 3).fill(ORANGE);
  badge(doc, 50, 34, 66);
  doc.fillColor(NAVY).font(TIMES_BOLD).fontSize(19).text(String(institution['institution.name']), 130, 40);
  doc.fillColor(GREY).font(TIMES).fontSize(10)
    .text(String(institution['institution.address']), 130, 64)
    .text(`${(institution['institution.phones'] as string[]).join('  |  ')}  |  ${String(institution['institution.email'])}`, 130, 78);
  doc.moveTo(50, 112).lineTo(545, 112).lineWidth(1.5).strokeColor(ORANGE).stroke();
  doc.fillColor(NAVY).font(TIMES_BOLD).fontSize(16).text(title, 50, 124);
}

function rows(doc: Doc, top: number, items: Pair[], x = 50, labelWidth = 130, width = 365): number {
  let y = top;
  for (const [label, value] of items) {
    doc.font(TIMES).fontSize(11).fillColor(GREY).text(label, x, y, { width: labelWidth });
    const low = doc.y;
    doc.fillColor(INK).text(value, x + labelWidth, y, { width });
    y = Math.max(doc.y, low, y + 14) + 4;
  }
  return y;
}

/** The person's picture, or an empty frame to stick one on. */
function photo(doc: Doc, path: string | null, x: number, y: number, width: number, height: number): void {
  if (path) {
    try {
      doc.save().rect(x, y, width, height).clip();
      doc.image(path, x, y, { cover: [width, height], align: 'center', valign: 'center' });
      doc.restore().rect(x, y, width, height).lineWidth(1).strokeColor(NAVY).stroke();
      return;
    } catch {
      doc.restore(); // A damaged picture must not stop the form.
    }
  }
  doc.rect(x, y, width, height).lineWidth(1).strokeColor(LINE).stroke();
  doc.fillColor(GREY).font(TIMES).fontSize(9).text('Photo', x, y + height / 2 - 5, { width, align: 'center' });
}

interface Column { title: string; width: number; align?: 'left' | 'center' | 'right' }

/** Draws a table, with a new page and the headings again when one page is not enough. */
function table(doc: Doc, top: number, columns: Column[], data: string[][], bottom = 770): number {
  let y = top;
  const at = columns.map((_, i) => 50 + columns.slice(0, i).reduce((sum, c) => sum + c.width, 0));
  const total = columns.reduce((sum, c) => sum + c.width, 0);
  const cell = (c: Column) => ({ width: c.width - 10, align: c.align ?? ('left' as const) });
  const header = () => {
    doc.font(TIMES_BOLD).fontSize(10);
    const height = Math.max(...columns.map((c) => doc.heightOfString(c.title, cell(c)))) + 10;
    doc.rect(50, y, total, height).fill(NAVY);
    doc.fillColor('white');
    columns.forEach((c, i) => doc.text(c.title, at[i]! + 5, y + 5, cell(c)));
    y += height;
  };
  header();
  data.forEach((line, n) => {
    doc.font(TIMES).fontSize(10.5);
    const height = Math.max(22, ...line.map((v, i) => doc.heightOfString(v, cell(columns[i]!)) + 10));
    if (y + height > bottom) {
      doc.addPage();
      y = 50;
      header();
      doc.font(TIMES).fontSize(10.5);
    }
    if (n % 2) doc.rect(50, y, total, height).fill(PALE);
    doc.fillColor(INK);
    line.forEach((v, i) => doc.text(v, at[i]! + 5, y + 6, cell(columns[i]!)));
    y += height;
    doc.moveTo(50, y).lineTo(50 + total, y).lineWidth(0.5).strokeColor(LINE).stroke();
  });
  return y;
}

function heading(doc: Doc, y: number, title: string): number {
  if (y > 720) {
    doc.addPage();
    y = 50;
  }
  doc.rect(50, y, 4, 16).fill(ORANGE);
  doc.fillColor(NAVY).font(TIMES_BOLD).fontSize(13).text(title, 61, y + 1, { width: 480 });
  return doc.y + 8;
}

function signatures(doc: Doc, y: number, left: string, right: string): void {
  if (y > 740) {
    doc.addPage();
    y = 90;
  }
  doc.moveTo(50, y).lineTo(240, y).moveTo(345, y).lineTo(545, y).lineWidth(0.7).strokeColor(GREY).stroke();
  doc.fillColor(GREY).font(TIMES).fontSize(10).text(left, 50, y + 5, { width: 200 }).text(right, 345, y + 5, { width: 200 });
}

export async function imageToPdf(path: string): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 40 });
  doc.image(path, 40, 40, { fit: [515, 762], align: 'center', valign: 'center' });
  return finish(doc);
}

// ── Receipt ──

export interface ReceiptData {
  institution: Institution;
  number: string; rraNumber: string | null; issued: string; student: string; registrationNumber: string; school: string; combination: string;
  amount: number; channel: string; reference: string; balance: number; reversed: boolean;
}

export async function receiptPdf(r: ReceiptData): Promise<Buffer> {
  const doc = page();
  letterhead(doc, r.institution, `Payment receipt ${r.number}`);
  const y = rows(doc, 160, [
    ['Issued', r.issued], ['Student', r.student], ['Student ID', r.registrationNumber], ['School', r.school], ['Course', r.combination],
    ['Paid by', r.channel], ['Reference', r.reference], ['RRA receipt number', r.rraNumber ?? 'Not recorded'],
  ]);
  doc.roundedRect(50, y + 10, 495, 58, 6).fill(PALE);
  doc.fillColor(GREY).font(TIMES).fontSize(11).text('Amount received', 66, y + 22).text('Balance today', 330, y + 22);
  doc.fillColor(NAVY).font(TIMES_BOLD).fontSize(17).text(money(r.amount), 66, y + 38).text(money(r.balance), 330, y + 38);
  if (r.reversed) doc.fillColor('#B42318').fontSize(13).text('This payment was later reversed. This receipt is no longer valid.', 50, y + 86);
  doc.fillColor(GREY).font(TIMES).fontSize(9).text('This is a LearnHub payment record. It does not replace the RRA electronic receipt.', 50, 770, { width: 495 });
  return finish(doc);
}

// ── School report ──

export interface ReportData {
  institution: Institution;
  kind: 'MIDTERM' | 'END_OF_TERM';
  school: string; student: string; registrationNumber: string; year: string; term: number; combination: string;
  /** Missing on reports frozen before classes were shown. */
  className?: string | null;
  subjects: { name: string; parts: { kind?: string; label: string; marks: number; maxMarks: number }[]; percentage: number | null; grade: string | null; remark: string | null }[];
  average: number | null; position: string | null; attendance: { attended: number; total: number; percentage: number | null };
  improve: string[]; headComment: string | null; approvedBy: string | null; approvedOn: string | null; notes: string[];
  photo: string | null;
  /** Shown instead of the signature while marks are still coming in. */
  provisional?: string;
}

const GROUPS: [title: string, labels: string[]][] = [
  ['Tests', ['Quiz', 'Chapter test']], ['Assignments', ['Assignment']], ['Midterm', ['Midterm']], ['End of term', ['End of term']],
];
const tidy = (n: number) => String(Math.round(n * 100) / 100);

export async function reportPdf(r: ReportData): Promise<Buffer> {
  const doc = page();
  letterhead(doc, r.institution, `School report: ${r.kind === 'MIDTERM' ? 'midterm' : 'end of term'}, term ${r.term}`);
  photo(doc, r.photo, 463, 122, 82, 100);
  let y = rows(doc, 152, [
    ['Student', r.student], ['Student ID', r.registrationNumber || 'Not issued yet'], ['School', r.school],
    ['Course', r.className ? `${r.combination} (${r.className})` : r.combination], ['Academic year', r.year],
  ], 50, 90, 310);
  y = Math.max(y, 228) + 8;

  const groups = GROUPS.filter(([title]) => r.kind === 'END_OF_TERM' || title !== 'End of term');
  const columns: Column[] = [
    { title: 'Subject', width: r.kind === 'END_OF_TERM' ? 100 : 154 },
    ...groups.map(([title]) => ({ title, width: 66, align: 'center' as const })),
    { title: 'Total', width: 44, align: 'center' }, { title: 'Grade', width: 41, align: 'center' }, { title: 'Remark', width: r.kind === 'END_OF_TERM' ? 46 : 58 },
  ];
  y = table(doc, y, columns, r.subjects.map((s) => [
    s.name,
    ...groups.map(([, labels]) => {
      const parts = s.parts.filter((p) => labels.includes(p.label));
      return parts.length ? `${tidy(parts.reduce((a, p) => a + p.marks, 0))} / ${tidy(parts.reduce((a, p) => a + p.maxMarks, 0))}` : '-';
    }),
    s.percentage === null ? '-' : `${s.percentage.toFixed(1)}%`, s.grade ?? '-', s.remark ?? '',
  ]), 700);

  if (y > 560) {
    doc.addPage();
    y = 50;
  }
  const boxes: Pair[] = [
    ['Average', r.average === null ? 'Not ready' : `${r.average.toFixed(1)}%`],
    ['Attendance', r.attendance.percentage === null ? 'No lessons yet' : `${r.attendance.percentage.toFixed(0)}%`],
    ['Position', r.position ?? 'Not shown'],
  ];
  boxes.forEach(([label, value], i) => {
    const x = 50 + i * 168;
    doc.roundedRect(x, y + 14, 159, 46, 5).fill(PALE).rect(x, y + 14, 4, 46).fill(ORANGE);
    doc.fillColor(GREY).font(TIMES).fontSize(10).text(label, x + 14, y + 21, { width: 140 });
    doc.fillColor(NAVY).font(TIMES_BOLD).fontSize(15).text(value, x + 14, y + 35, { width: 140, lineBreak: false });
  });
  y = rows(doc, y + 74, [
    ...(r.attendance.total ? [['Lessons attended', `${r.attendance.attended} of ${r.attendance.total}`] as Pair] : []),
    ['Areas to improve', r.improve.join(', ') || 'None found in the marks so far'],
    ['Head of School', r.headComment ?? ''],
  ]);
  if (r.notes.length) {
    doc.fillColor(GREY).font(TIMES_ITALIC).fontSize(9).text(r.notes.join(' '), 50, y + 4, { width: 495 });
    y = doc.y;
  }
  if (r.provisional) {
    doc.roundedRect(50, y + 16, 495, 30, 5).fill('#FFF1E2');
    doc.fillColor('#8A3D00').font(TIMES_BOLD).fontSize(11).text(r.provisional, 62, y + 25, { width: 470 });
  } else signatures(doc, Math.max(y + 60, 700), r.approvedBy ? `${r.approvedBy}, Head of School` : 'Head of School', r.approvedOn ? `Approved ${r.approvedOn}` : 'Date and stamp');
  return finish(doc);
}

// ── Student registration form ──

export interface RegistrationForm {
  institution: Institution;
  photo: string | null;
  title: string;
  sections: { title: string; items: Pair[] }[];
  footer: string;
}

export async function registrationPdf(f: RegistrationForm): Promise<Buffer> {
  const doc = page();
  letterhead(doc, f.institution, f.title);
  photo(doc, f.photo, 455, 128, 90, 110);
  let y = 156;
  f.sections.forEach((section, i) => {
    y = heading(doc, i ? y + 6 : y, section.title);
    // Two columns, except beside the photo.
    const beside = i === 0;
    const half = Math.ceil(section.items.length / (beside ? 1 : 2));
    if (beside) y = Math.max(rows(doc, y, section.items, 50, 130, 260), 246);
    else {
      const left = rows(doc, y, section.items.slice(0, half), 50, 105, 135);
      y = Math.max(left, rows(doc, y, section.items.slice(half), 305, 105, 135));
    }
  });
  if (y > 690) {
    doc.addPage();
    y = 50;
  }
  doc.fillColor(GREY).font(TIMES_ITALIC).fontSize(9).text(f.footer, 50, y + 8, { width: 495 });
  signatures(doc, Math.max(doc.y + 46, 735), 'Student signature and date', 'Done by, signature and stamp');
  return finish(doc);
}

// ── Agreement ──

export interface AgreementData { institution: Institution; title: string; version: number; body: string; signed: { name: string; role: string; at: string; id: string } | null }

export async function agreementPdf(a: AgreementData): Promise<Buffer> {
  const doc = page();
  letterhead(doc, a.institution, a.title);
  doc.fillColor(GREY).font(TIMES).fontSize(10).text(`Version ${a.version}`, 50, 146);
  doc.moveDown(0.6);
  for (const line of a.body.split('\n')) {
    if (!line.trim()) continue;
    if (line.startsWith('# ')) doc.moveDown(0.35).fillColor(NAVY).font(TIMES_BOLD).fontSize(12).text(line.slice(2), 50, undefined, { width: 495 });
    else doc.fillColor(INK).font(TIMES).fontSize(11).text(line, 50, undefined, { width: 495, align: 'justify', lineGap: 1.5 });
  }
  let y = doc.y + 18;
  if (y > 690) {
    doc.addPage();
    y = 60;
  }
  doc.roundedRect(50, y, 495, 72, 6).fill(PALE).rect(50, y, 4, 72).fill(ORANGE);
  if (a.signed) {
    doc.fillColor(NAVY).font(TIMES_ITALIC).fontSize(19).text(a.signed.name, 66, y + 10, { width: 460, lineBreak: false });
    doc.fillColor(INK).font(TIMES).fontSize(10).text(`${a.signed.role}. Signed by choosing "I agree" on ${a.signed.at}.`, 66, y + 38, { width: 460 });
    doc.fillColor(GREY).fontSize(9).text(`Signature record ${a.signed.id}`, 66, y + 53, { width: 460 });
  } else doc.fillColor(GREY).font(TIMES).fontSize(11).text('Not signed yet.', 66, y + 28);
  return finish(doc);
}

// ── Weekly report ──

export interface WeeklyData {
  title: string; name: string; role: string; period: string;
  facts: { label: string; value: string }[];
  tables: { title: string; columns: string[]; rows: string[][]; empty: string }[];
}

export async function weeklyPdf(institution: Institution, w: WeeklyData): Promise<Buffer> {
  const doc = page();
  letterhead(doc, institution, w.title);
  let y = rows(doc, 152, [['Name', w.name], ['Role', w.role], ['Week', w.period]], 50, 70, 400) + 4;
  w.facts.forEach((f, i) => {
    const x = 50 + (i % 3) * 168;
    const top = y + Math.floor(i / 3) * 54;
    doc.roundedRect(x, top, 159, 46, 5).fill(PALE).rect(x, top, 4, 46).fill(ORANGE);
    doc.fillColor(GREY).font(TIMES).fontSize(10).text(f.label, x + 14, top + 7, { width: 140, lineBreak: false });
    doc.fillColor(NAVY).font(TIMES_BOLD).fontSize(15).text(f.value, x + 14, top + 22, { width: 142, height: 18, ellipsis: true });
  });
  y += Math.ceil(w.facts.length / 3) * 54 + 8;
  for (const t of w.tables) {
    y = heading(doc, y + 8, t.title);
    if (!t.rows.length) {
      doc.fillColor(GREY).font(TIMES).fontSize(11).text(t.empty, 50, y, { width: 495 });
      y = doc.y;
    } else y = table(doc, y, t.columns.map((title) => ({ title, width: 495 / t.columns.length })), t.rows);
  }
  return finish(doc);
}

// ── Certificate ──

export interface CertificateData {
  kind: 'YEAR' | 'COURSE'; student: string; registrationNumber: string; school: string; course: string; subjects: string[];
  /** "2027" for a year, or the course name. Also stops a second certificate for the same thing. */
  period: string; started: string | null; completed: string; average: number | null; lessons: number; tests: number; headName: string | null;
}

export async function certificatePdf(institution: Institution, c: CertificateData, number: string, issued: string, stamp?: string): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 0 });
  const [W, H] = [841.89, 595.28];
  doc.rect(0, 0, W, H).fill('white');
  // Folded ribbons in the brand colours, drawn as facets so that the corners look raised.
  const facet = (colour: string, ...points: [number, number][]) => doc.polygon(...points).fill(colour);
  facet(NAVY, [0, 0], [250, 0], [0, 250]);
  facet('#0B3B8C', [0, 250], [92, 158], [60, 300], [0, 360]);
  facet(ORANGE, [250, 0], [330, 0], [0, 330], [0, 250]);
  facet('#C95F00', [290, 0], [330, 0], [165, 165], [145, 145]);
  facet(NAVY, [W, H], [W - 250, H], [W, H - 250]);
  facet('#0B3B8C', [W, H - 250], [W - 92, H - 158], [W - 60, H - 300], [W, H - 360]);
  facet(ORANGE, [W - 250, H], [W - 330, H], [W, H - 330], [W, H - 250]);
  facet('#C95F00', [W - 290, H], [W - 330, H], [W - 165, H - 165], [W - 145, H - 145]);
  doc.roundedRect(40, 34, W - 80, H - 68, 10).fill('white');
  doc.roundedRect(40, 34, W - 80, H - 68, 10).lineWidth(2).strokeColor(NAVY).stroke();
  doc.roundedRect(47, 41, W - 94, H - 82, 7).lineWidth(0.8).strokeColor(ORANGE).stroke();

  badge(doc, W / 2 - 40, 52, 80);
  const centre = (t: string, y: number, size: number, font: string, colour: string, width = 660) =>
    doc.fillColor(colour).font(font).fontSize(size).text(t, (W - width) / 2, y, { width, align: 'center' });
  centre(String(institution['institution.name']), 138, 13, TIMES_BOLD, GREY);
  centre(c.kind === 'YEAR' ? 'Certificate of Completion' : 'Certificate of Achievement', 160, 37, TIMES_BOLD, NAVY);
  centre('This certificate is awarded to', 216, 15, TIMES, GREY);
  const size = c.student.length > 34 ? 26 : 34;
  centre(c.student, 240, size, 'Times-BoldItalic', NAVY);
  doc.moveTo(W / 2 - 190, 286).lineTo(W / 2 + 190, 286).lineWidth(1.2).strokeColor(ORANGE).stroke();
  centre(`Student ID ${c.registrationNumber}`, 293, 12.5, TIMES, GREY);
  const what = c.kind === 'YEAR' ? `for completing the ${c.period} academic year in` : 'for completing the course in';
  centre(what, 323, 15, TIMES, INK);
  centre(c.course, 346, 22, TIMES_BOLD, NAVY);
  let y = doc.y + 6;
  if (c.subjects.length) {
    centre(c.subjects.join(', '), y, 11.5, TIMES, GREY);
    y = doc.y + 4;
  }
  const facts = [`at ${c.school}`, c.started ? `from ${c.started} to ${c.completed}` : `on ${c.completed}`].join(', ');
  centre(facts, y, 12.5, TIMES, INK);
  const record = [c.lessons ? `${c.lessons} ${c.lessons === 1 ? 'lesson' : 'lessons'} finished` : null, c.tests ? `${c.tests} ${c.tests === 1 ? 'assessment' : 'assessments'} taken` : null, c.average !== null ? `average ${c.average.toFixed(1)}%` : null].filter(Boolean);
  if (record.length) centre(`Learning record: ${record.join(', ')}`, doc.y + 4, 11.5, TIMES_ITALIC, GREY);

  doc.moveTo(120, 478).lineTo(310, 478).moveTo(W - 310, 478).lineTo(W - 120, 478).lineWidth(0.8).strokeColor(GREY).stroke();
  doc.fillColor(INK).font(TIMES_BOLD).fontSize(11).text(c.headName ?? '', 120, 483, { width: 190, align: 'center' }).text('LEARNHUB Ltd', W - 310, 483, { width: 190, align: 'center' });
  doc.fillColor(GREY).font(TIMES).fontSize(10).text('Head of School', 120, 497, { width: 190, align: 'center' }).text('Signature and stamp', W - 310, 497, { width: 190, align: 'center' });
  // A seal with a lit edge.
  doc.circle(W / 2, 480, 35).fill('#C95F00').circle(W / 2 - 1.5, 478, 34).fill(ORANGE).circle(W / 2 - 1.5, 478, 27).lineWidth(1.2).strokeColor('white').stroke();
  doc.fillColor('white').font(TIMES_BOLD).fontSize(11).text('LearnHub', W / 2 - 31.5, 467, { width: 60, align: 'center' }).fontSize(13).text(issued.slice(-4), W / 2 - 31.5, 480, { width: 60, align: 'center' });
  centre(`Certificate ${number}. Issued ${issued}.`, 530, 10, TIMES, GREY);
  if (stamp) {
    doc.save().rotate(-24, { origin: [W / 2, H / 2] }).fillColor('#B42318').opacity(0.28).font(TIMES_BOLD).fontSize(80).text(stamp, 0, H / 2 - 40, { width: W, align: 'center' }).restore();
  }
  return finish(doc);
}
