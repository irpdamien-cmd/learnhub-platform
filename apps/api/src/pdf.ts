import { existsSync } from 'node:fs';
import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import { ROOT } from './config.js';

const NAVY = '#001F54';
const ORANGE = '#FF7A00';
const GREY = '#5B6475';
const LOGO = join(ROOT, 'assets', 'logo.jpg');
const money = (n: number) => `${n.toLocaleString('en-US').replace(/,/g, ' ')} RWF`;

type Doc = InstanceType<typeof PDFDocument>;

function finish(doc: Doc): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

/** `institution` is the full settings object; only the institution.* keys are used. */
function letterhead(doc: Doc, institution: Record<string, unknown>, title: string): void {
  if (existsSync(LOGO)) doc.image(LOGO, 50, 40, { width: 62 });
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(17).text(String(institution['institution.name']), 125, 46);
  doc.fillColor(GREY).font('Helvetica').fontSize(9)
    .text(String(institution['institution.address']), 125, 68)
    .text(`${(institution['institution.phones'] as string[]).join('  |  ')}  |  ${String(institution['institution.email'])}`, 125, 81);
  doc.moveTo(50, 112).lineTo(545, 112).lineWidth(2).strokeColor(ORANGE).stroke();
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(14).text(title, 50, 128);
}

function rows(doc: Doc, top: number, items: [string, string][], x = 50, labelWidth = 130, width = 365): number {
  let y = top;
  for (const [label, value] of items) {
    doc.font('Helvetica').fontSize(10).fillColor(GREY).text(label, x, y, { width: labelWidth });
    doc.fillColor('#111827').text(value, x + labelWidth, y, { width });
    y = Math.max(doc.y, y + 14) + 4;
  }
  return y;
}

export async function imageToPdf(path: string): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 40 });
  doc.image(path, 40, 40, { fit: [515, 762], align: 'center', valign: 'center' });
  return finish(doc);
}

export interface ReceiptData {
  institution: Record<string, unknown>;
  number: string; rraNumber: string | null; issued: string; student: string; registrationNumber: string; school: string; combination: string;
  amount: number; channel: string; reference: string; balance: number; reversed: boolean;
}

export async function receiptPdf(r: ReceiptData): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  letterhead(doc, r.institution, `Payment receipt ${r.number}`);
  const y = rows(doc, 160, [
    ['Issued', r.issued], ['Student', r.student], ['Registration number', r.registrationNumber], ['School', r.school], ['Course', r.combination],
    ['Paid by', r.channel], ['Reference', r.reference], ['RRA receipt number', r.rraNumber ?? 'Not recorded'],
  ]);
  doc.roundedRect(50, y + 10, 495, 58, 6).fill('#F3F5FA');
  doc.fillColor(GREY).font('Helvetica').fontSize(10).text('Amount received', 66, y + 22).text('Balance today', 330, y + 22);
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(16).text(money(r.amount), 66, y + 38).text(money(r.balance), 330, y + 38);
  if (r.reversed) doc.fillColor('#B42318').fontSize(13).text('This payment was later reversed. This receipt is no longer valid.', 50, y + 86);
  doc.fillColor(GREY).font('Helvetica').fontSize(8).text('This is a LearnHub payment record. It does not replace the RRA electronic receipt.', 50, 770, { width: 495 });
  return finish(doc);
}

export interface ReportData {
  institution: Record<string, unknown>;
  kind: 'MIDTERM' | 'END_OF_TERM';
  school: string; student: string; registrationNumber: string; year: string; term: number; combination: string;
  subjects: { name: string; parts: { label: string; marks: number; maxMarks: number }[]; percentage: number | null; grade: string | null; remark: string | null }[];
  average: number | null; position: string | null; attendance: { attended: number; total: number; percentage: number | null };
  improve: string[]; headComment: string | null; approvedBy: string | null; approvedOn: string | null; notes: string[];
}

export async function reportPdf(r: ReportData): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  letterhead(doc, r.institution, r.kind === 'MIDTERM' ? 'Midterm academic report' : 'End-of-term academic report');
  const left = rows(doc, 156, [['Student', r.student], ['Registration number', r.registrationNumber], ['School', r.school]], 50, 110, 150);
  const right = rows(doc, 156, [['Academic year', r.year], ['Term', String(r.term)], ['Course', r.combination]], 320, 80, 145);

  let y = Math.max(left, right) + 10;
  const x = [50, 185, 360, 410, 452];
  const w = [130, 170, 45, 38, 93];
  const header = () => {
    doc.rect(50, y, 495, 20).fill(NAVY);
    doc.fillColor('white').font('Helvetica-Bold').fontSize(9);
    ['Subject', 'Marks', 'Total %', 'Grade', 'Remark'].forEach((t, i) => doc.text(t, x[i]! + 5, y + 6, { width: w[i]! - 5, lineBreak: false }));
    y += 20;
  };
  header();
  for (const s of r.subjects) {
    const parts = s.parts.map((p) => `${p.label} ${p.marks}/${p.maxMarks}`).join(', ') || 'No marks recorded';
    const cells = [s.name, parts, s.percentage === null ? '-' : s.percentage.toFixed(1), s.grade ?? '-', s.remark ?? ''];
    doc.font('Helvetica').fontSize(9);
    const height = Math.max(20, ...cells.map((c, i) => doc.heightOfString(c, { width: w[i]! - 5 }) + 10));
    if (y + height > 700) {
      doc.addPage();
      y = 50;
      header();
    }
    doc.fillColor('#111827').font('Helvetica').fontSize(9);
    cells.forEach((c, i) => doc.text(c, x[i]! + 5, y + 5, { width: w[i]! - 5 }));
    y += height;
    doc.moveTo(50, y).lineTo(545, y).lineWidth(0.5).strokeColor('#D5DAE4').stroke();
  }
  if (y > 540) {
    doc.addPage();
    y = 50;
  }
  y = rows(doc, y + 14, [
    ['Average', r.average === null ? 'Not available' : `${r.average.toFixed(1)}%`],
    ...(r.position ? [['Position', r.position] as [string, string]] : []),
    ['Attendance', r.attendance.percentage === null ? 'No lessons recorded' : `${r.attendance.attended} of ${r.attendance.total} lessons (${r.attendance.percentage.toFixed(0)}%)`],
    ['Areas to improve', r.improve.join(', ') || 'None identified'],
    ['Head of School', r.headComment ?? ''],
    ...r.notes.map((n) => ['Note', n] as [string, string]),
  ]);
  y = Math.max(y + 30, 660);
  if (y > 720) {
    doc.addPage();
    y = 80;
  }
  doc.moveTo(50, y + 30).lineTo(230, y + 30).moveTo(340, y + 30).lineTo(520, y + 30).lineWidth(0.7).strokeColor(GREY).stroke();
  doc.fillColor(GREY).font('Helvetica').fontSize(9)
    .text(r.approvedBy ? `${r.approvedBy}, Head of School` : 'Head of School', 50, y + 35, { width: 200 })
    .text(r.approvedOn ? `Approved ${r.approvedOn}` : 'Date and stamp', 340, y + 35, { width: 200 });
  return finish(doc);
}
