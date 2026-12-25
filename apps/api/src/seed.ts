import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import ffmpegPath from 'ffmpeg-static';
import { execFileSync } from 'node:child_process';
import PDFDocument from 'pdfkit';
import { createAccounts } from './accounts.js';
import { hashPassword } from './auth.js';
import { FEES, loadCatalogue } from './catalogue-data.js';
import { addDays, Db, kigaliTime, kigaliToday, sha256 } from './common.js';
import { config } from './config.js';
import { DemoData } from './demo.js';
import { Finance } from './finance.js';
import { Notifier } from './notifications.js';
import { monthlyDates } from './office.js';
import { TIMES, TIMES_BOLD } from './pdf.js';
import { Settings } from './settings.js';
import { Storage } from './storage.js';

/**
 * Usage:
 *   node dist/seed.js                     the catalogue only, safe for production
 *   node dist/seed.js admin EMAIL "NAME"  the first Main Administrator, who then uses "Forgot password"
 *   node dist/seed.js demo [PASSWORD]     invented people and records, refused in production
 *   node dist/seed.js remove-demo         removes the invented students and their records; real students stay
 *   node dist/seed.js accounts FILE       real accounts with first passwords, from a file kept off GitHub (see accounts.ts)
 */
const db = new Db();
const [mode, arg1, arg2] = process.argv.slice(2);
try {
  await loadCatalogue(db);
  console.log('Catalogue is loaded');
  if (mode === 'admin') await firstAdmin(arg1, arg2);
  if (mode === 'demo') await demo(arg1);
  if (mode === 'accounts') {
    if (!arg1) throw new Error('Give the path of the accounts file');
    await createAccounts(db, arg1);
  }
  if (mode === 'remove-demo') {
    const r = await new DemoData(db, new Storage()).removeStudents(null);
    console.log(`Removed ${r.students} demo students, ${r.records} records and ${r.files} files`);
  }
} finally {
  await db.$disconnect();
}

async function firstAdmin(email?: string, fullName?: string): Promise<void> {
  if (!email || !fullName) throw new Error('Give an email address and a name');
  if (await db.user.findFirst({ where: { role: 'MAIN_ADMIN' } })) throw new Error('A Main Administrator already exists');
  await db.user.create({ data: { email: email.toLowerCase(), fullName, role: 'MAIN_ADMIN', status: 'ACTIVE', passwordHash: await hashPassword(randomUUID()) } });
  console.log('Created. Open the site, choose "Forgot password" and enter this email address.');
}

async function demo(password?: string): Promise<void> {
  if (config.APP_ENV === 'production') throw new Error('Demo data is not allowed in production');
  if (await db.user.findFirst({ where: { email: { endsWith: '@demo.learnhub.test' } } })) {
    console.log('Demo data is already loaded');
    return;
  }
  const settings = new Settings(db);
  const storage = new Storage();
  const finance = new Finance(db, settings, new Notifier(db, settings));
  const passwordHash = await hashPassword(password ?? randomUUID());
  const today = kigaliToday();

  // Invented dates: LearnHub has not published its 2027 calendar yet.
  const start = addDays(today, -60);
  const year = await db.academicYear.create({
    data: {
      name: 'DEMO year (invented dates)', startsOn: new Date(start), endsOn: new Date(addDays(start, 330)), current: true,
      terms: { create: [0, 1, 2].map((i) => ({ number: i + 1, startsOn: new Date(addDays(start, i * 115)), endsOn: new Date(addDays(start, i * 115 + 100)) })) },
      fees: { create: FEES.map((f) => ({ ...f })) },
    }, include: { terms: { orderBy: { number: 'asc' } } },
  });
  const term = year.terms[0]!;
  await db.setting.upsert({ where: { key: 'meetings.server' }, create: { key: 'meetings.server', value: 'https://meet.jit.si' }, update: {} });

  const own = await db.school.findUniqueOrThrow({ where: { code: 'LEARNHUB' } });
  const partner = await db.school.create({ data: { code: 'DEMOPART', name: 'Demo Partner School', kind: 'PARTNER', district: 'Demo district' } });
  const staff = (name: string, fullName: string, role: 'MAIN_ADMIN' | 'HEAD_OF_SCHOOL' | 'ACCOUNTANT' | 'STUDENT_AFFAIRS' | 'TEACHER', schoolId: string | null) =>
    db.user.create({ data: { email: `${name}@demo.learnhub.test`, fullName, role, schoolId, status: 'ACTIVE', passwordHash } });
  const admin = await staff('admin', 'Demo Administrator', 'MAIN_ADMIN', null);
  const head = await staff('head', 'Demo Head Teacher', 'HEAD_OF_SCHOOL', own.id);
  const accountant = await staff('accountant', 'Demo Accountant', 'ACCOUNTANT', null);
  const affairs = await staff('affairs', 'Demo Affairs Officer', 'STUDENT_AFFAIRS', own.id);
  const teacher = await staff('teacher', 'Demo Teacher One', 'TEACHER', own.id);
  const teacher2 = await staff('teacher2', 'Demo Teacher Two', 'TEACHER', own.id);
  await staff('partner.head', 'Demo Partner Head', 'HEAD_OF_SCHOOL', partner.id);
  const partnerTeacher = await staff('partner.teacher', 'Demo Partner Teacher', 'TEACHER', partner.id);
  await staff('partner.affairs', 'Demo Partner Officer', 'STUDENT_AFFAIRS', partner.id);

  const subject = Object.fromEntries((await db.subject.findMany()).map((s) => [s.code, s]));
  const mcb = await db.combination.findUniqueOrThrow({ where: { code: 'MCB' } });
  const meg = await db.combination.findUniqueOrThrow({ where: { code: 'MEG' } });
  const klass = (schoolId: string, name: string, combinationId: string, teachers: [string, string][]) =>
    db.classGroup.create({ data: { schoolId, yearId: year.id, combinationId, name, programme: 'ONLINE', capacity: 60, assignments: { create: teachers.map(([teacherId, code]) => ({ teacherId, subjectId: subject[code]!.id })) } } });
  const classA = await klass(own.id, 'MCB Online A', mcb.id, [[teacher.id, 'MATH001'], [teacher2.id, 'CHEM002'], [teacher2.id, 'BIO003']]);
  const classB = await klass(partner.id, 'MEG Weekend A', meg.id, [[partnerTeacher.id, 'MATH001'], [partnerTeacher.id, 'GEO005']]);

  const chapter = async (code: string, number: number, title: string) => db.chapter.create({ data: { subjectId: subject[code]!.id, number, title } });
  const sequences = await chapter('MATH001', 1, 'Sequences and series');
  const logs = await chapter('MATH001', 2, 'Logarithms');
  const atoms = await chapter('CHEM002', 1, 'Atomic structure');
  const cells = await chapter('BIO003', 1, 'Cells');

  // ── Students ──
  const person = async (i: number, schoolId: string, combinationId: string, classId: string | null, paid: number) => {
    const email = i === 1 ? 'student@demo.learnhub.test' : `student${String(i).padStart(2, '0')}@demo.learnhub.test`;
    const fullName = `Demo Student ${String(i).padStart(2, '0')}`;
    const user = await db.user.create({
      data: {
        email, fullName, role: 'STUDENT', status: 'ACTIVE', passwordHash,
        application: {
          create: {
            schoolId, combinationId, programme: 'ONLINE', status: 'APPROVED', learnerType: 'PRIVATE_CANDIDATE', reference: `APP-DEMO-${String(i).padStart(5, '0')}`, submittedAt: new Date(), decidedAt: new Date(), decidedById: affairs.id,
            personal: { fullName, birthDate: '2000-01-01', gender: i % 2 ? 'FEMALE' : 'MALE', nationality: 'Rwandan', idType: 'PASSPORT', idNumber: `DEMO${i}`, phone: '+250000000000', province: 'Demo', district: 'Demo', sector: 'Demo', cell: 'Demo' },
            guardian: { fullName: 'Demo Guardian', relationship: 'Parent', phone: '+250000000000', address: 'Demo' },
            academic: { previousSchool: 'Demo School', highestLevel: 'O_LEVEL', oLevelYear: 2018, examYear: 2027 },
          },
        },
      },
    });
    const student = await db.student.create({ data: { userId: user.id, learnerType: 'PRIVATE_CANDIDATE', schoolId, combinationId, classId } });
    await db.$transaction(async (tx) => {
      await finance.billTerm(tx, student.id, term.id, admin.id);
      if (paid) {
        const reference = `DEMO${String(i).padStart(6, '0')}`;
        const claim = await tx.paymentClaim.create({ data: { studentId: student.id, amount: paid, channel: 'EKASH', reference, paidAt: new Date(), status: 'VERIFIED', submittedById: user.id, reviewedById: accountant.id, reviewedAt: new Date() } });
        const entry = await tx.ledgerEntry.create({ data: { studentId: student.id, kind: 'PAYMENT', amount: paid, channel: 'EKASH', reference, claimId: claim.id, description: 'Payment by eKash', createdById: accountant.id } });
        await tx.receipt.create({ data: { entryId: entry.id, number: `RCT-DEMO-${String(i).padStart(5, '0')}` } });
      }
      await finance.registerIfReady(tx, student.id, null);
    });
    return { ...student, userId: user.id };
  };
  const students: Awaited<ReturnType<typeof person>>[] = [];
  for (let i = 1; i <= 12; i++) students.push(await person(i, own.id, mcb.id, classA.id, [60_000, 110_000, 11_000, 55_000][i % 4]!));
  for (let i = 13; i <= 18; i++) students.push(await person(i, partner.id, meg.id, classB.id, i % 2 ? 50_000 : 25_000));
  for (const [i, s] of students.entries()) {
    const picture = await silhouette(i);
    await db.user.update({ where: { id: s.userId }, data: { photoKey: await put(storage, 'photos', picture), photoMime: 'image/png' } });
  }
  const unpaid = await person(19, own.id, mcb.id, null, 0);
  await db.paymentClaim.create({ data: { studentId: unpaid.id, amount: 11_000, channel: 'EKASH', reference: 'DEMOWAIT01', paidAt: new Date(), submittedById: unpaid.userId } });

  // ── One application waiting for review ──
  const applicant = await db.user.create({ data: { email: 'applicant@demo.learnhub.test', fullName: 'Demo Applicant', role: 'STUDENT', status: 'ACTIVE', passwordHash } });
  const waiting = await db.application.create({
    data: {
      userId: applicant.id, learnerType: 'PRIVATE_CANDIDATE', schoolId: own.id, combinationId: mcb.id, programme: 'ONLINE', status: 'SUBMITTED', submittedAt: new Date(), reference: 'APP-DEMO-00020',
      personal: { fullName: 'Demo Applicant', birthDate: '2001-05-04', gender: 'FEMALE', nationality: 'Rwandan', idType: 'PASSPORT', idNumber: 'DEMO20', phone: '+250000000000', province: 'Demo', district: 'Demo', sector: 'Demo', cell: 'Demo' },
      guardian: { fullName: 'Demo Guardian', relationship: 'Parent', phone: '+250000000000', address: 'Demo' },
      academic: { previousSchool: 'Demo School', highestLevel: 'O_LEVEL', oLevelYear: 2019, examYear: 2027 },
    },
  });
  // A primary student sends a photo only.
  const p4 = await db.combination.findUniqueOrThrow({ where: { code: 'P4' } });
  const pupil = await db.user.create({ data: { email: 'pupil@demo.learnhub.test', fullName: 'Demo Pupil', role: 'STUDENT', status: 'ACTIVE', passwordHash } });
  const pupilApplication = await db.application.create({
    data: {
      userId: pupil.id, learnerType: 'PRIMARY', schoolId: own.id, combinationId: p4.id, programme: 'ONLINE', status: 'SUBMITTED', submittedAt: new Date(), reference: 'APP-DEMO-00021',
      personal: { fullName: 'Demo Pupil', birthDate: '2016-05-04', gender: 'MALE', nationality: 'Rwandan', phone: '+250000000000', province: 'Demo', district: 'Demo', sector: 'Demo', cell: 'Demo' },
      guardian: { fullName: 'Demo Guardian', relationship: 'Parent', phone: '+250000000000', address: 'Demo' }, academic: { previousSchool: 'Demo Primary School' },
    },
  });
  const pupilPhoto = await silhouette(21);
  await db.document.create({ data: { applicationId: pupilApplication.id, type: 'PASSPORT_PHOTO', fileName: 'demo-photo.png', mime: 'image/png', size: pupilPhoto.length, storageKey: await put(storage, 'documents', pupilPhoto), sha256: sha256(pupilPhoto) } });
  for (const type of ['NATIONAL_ID', 'PASSPORT_PHOTO', 'O_LEVEL_RESULT'] as const) {
    const photo = type === 'PASSPORT_PHOTO';
    const bytes = photo ? await silhouette(20) : await pdf(`DEMO ${type.replaceAll('_', ' ')}`, ['This is an invented document for testing. It belongs to nobody.']);
    const key = await put(storage, 'documents', bytes);
    await db.document.create({ data: { applicationId: waiting.id, type, fileName: `demo-${type.toLowerCase()}.${photo ? 'png' : 'pdf'}`, mime: photo ? 'image/png' : 'application/pdf', size: bytes.length, storageKey: key, sha256: sha256(bytes) } });
  }

  // ── Materials ──
  const material = async (authorId: string, code: string, chapterId: string, kind: 'NOTES' | 'VIDEO', title: string, objective: string, file: Buffer | string, status: 'APPROVED' | 'SUBMITTED') => {
    const m = await db.material.create({ data: { schoolId: own.id, shared: true, subjectId: subject[code]!.id, chapterId, authorId, kind, title, objective, downloadable: kind === 'NOTES' } });
    const key = typeof file === 'string' ? file : await put(storage, 'materials', file);
    const size = (await stat(storage.path(key))).size;
    const v = await db.materialVersion.create({ data: { materialId: m.id, version: 1, fileName: kind === 'VIDEO' ? 'lesson.mp4' : 'notes.pdf', mime: kind === 'VIDEO' ? 'video/mp4' : 'application/pdf', size, storageKey: key, status, submittedAt: new Date(), videoState: kind === 'VIDEO' ? 'QUEUED' : 'NONE', durationSeconds: kind === 'VIDEO' ? (title.startsWith('Demo') ? 20 : 90) : null, exceptionReason: kind === 'VIDEO' ? 'Short sample for the demo' : null, ...(status === 'APPROVED' ? { reviewedAt: new Date() } : {}) } });
    if (status === 'APPROVED') await db.material.update({ where: { id: m.id }, data: { publishedId: v.id } });
  };
  await material(teacher.id, 'MATH001', sequences.id, 'NOTES', 'Arithmetic sequences', 'Find any term and the sum of an arithmetic sequence', await pdf('Arithmetic sequences', ['In an arithmetic sequence, each term is the one before it plus a fixed number d.', 'Term n is u(n) = u(1) + (n - 1)d.', 'Example: 3, 7, 11, 15 has u(1) = 3 and d = 4, so the tenth term is 3 + 9 x 4 = 39.', 'The sum of the first n terms is n(u(1) + u(n)) / 2.']), 'APPROVED');
  await material(teacher.id, 'MATH001', logs.id, 'NOTES', 'Laws of logarithms', 'Simplify expressions that contain logarithms', await pdf('Laws of logarithms', ['log(ab) = log a + log b', 'log(a / b) = log a - log b', 'log(a^n) = n log a', 'Example: log 2 + log 50 = log 100 = 2 in base 10.']), 'APPROVED');
  await material(teacher2.id, 'CHEM002', atoms.id, 'NOTES', 'Protons, neutrons and electrons', 'Describe the parts of an atom', await pdf('Atomic structure', ['The atomic number is the number of protons.', 'The mass number is protons plus neutrons.', 'A neutral atom has as many electrons as protons.']), 'APPROVED');
  await material(teacher2.id, 'BIO003', cells.id, 'NOTES', 'Plant and animal cells', 'Compare plant and animal cells', await pdf('Cells', ['Both have a nucleus, cytoplasm and a cell membrane.', 'Plant cells also have a cell wall, chloroplasts and a large vacuole.']), 'SUBMITTED');
  // Every chapter has a video first and its notes after it.
  for (const [author, code, chapterId, title, objective] of [
    [teacher.id, 'MATH001', logs.id, 'Demo lesson: logarithms', 'See where the video of this chapter appears'],
    [teacher2.id, 'CHEM002', atoms.id, 'Demo lesson: the atom', 'See where the video of this chapter appears'],
    [teacher2.id, 'BIO003', cells.id, 'Demo lesson: the cell', 'See where the video of this chapter appears'],
  ] as const) await material(author, code, chapterId, 'VIDEO', title, objective, await demoVideo(storage, title), 'APPROVED');
  const videoKey = `video-source/${randomUUID()}`;
  await mkdir(dirname(storage.path(videoKey)), { recursive: true });
  execFileSync(ffmpegPath as unknown as string, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=24:duration=90', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=90', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-af', 'volume=0.05', '-f', 'mp4', storage.path(videoKey)]);
  await material(teacher.id, 'MATH001', sequences.id, 'VIDEO', 'Sample video (test picture)', 'Check that video streaming works', videoKey, 'APPROVED');

  // The second way to add a video: it stays on YouTube and plays inside LearnHub. This one is free to share (Blender Foundation).
  const film = await db.material.create({ data: { schoolId: own.id, shared: true, subjectId: subject.BIO003!.id, chapterId: cells.id, authorId: teacher2.id, kind: 'VIDEO', title: 'A film from YouTube', objective: 'See a YouTube video play inside LearnHub' } });
  const onYoutube = await db.materialVersion.create({ data: { materialId: film.id, version: 1, youtubeId: 'aqz-KE-bpKQ', fileName: 'youtu.be/aqz-KE-bpKQ', mime: 'video/youtube', size: 0, status: 'APPROVED', submittedAt: new Date(), reviewedAt: new Date(), videoState: 'READY', durationSeconds: 635, exceptionReason: 'Short sample for the demo' } });
  await db.material.update({ where: { id: film.id }, data: { publishedId: onYoutube.id } });

  // ── Assessments: the questions and answers are real mathematics, the results are invented ──
  const q = (chapterId: string, type: 'MULTIPLE_CHOICE' | 'NUMERICAL' | 'TRUE_FALSE' | 'ESSAY' | 'SHORT_ANSWER', prompt: string, options: object, key: object, explanation: string | null) =>
    db.question.create({ data: { authorId: teacher.id, chapterId, type, prompt, options, key: { create: { key, explanation } } } });
  const abc = (...t: string[]) => ({ choices: t.map((text, i) => ({ id: 'abcd'[i]!, text })) });
  const questions = [
    await q(sequences.id, 'MULTIPLE_CHOICE', 'What is the tenth term of 3, 7, 11, 15, ...?', abc('36', '39', '40', '43'), { correct: 'b' }, '3 + 9 x 4 = 39'),
    await q(sequences.id, 'NUMERICAL', 'Find the sum of the first 20 positive whole numbers.', {}, { value: 210, tolerance: 0 }, '20 x 21 / 2 = 210'),
    await q(logs.id, 'TRUE_FALSE', 'log(ab) = log a + log b for positive a and b.', {}, { correct: true }, null),
    await q(logs.id, 'NUMERICAL', 'Find log 2 + log 50 in base 10.', {}, { value: 2, tolerance: 0.001 }, 'log 100 = 2'),
  ];
  const essay = await q(sequences.id, 'ESSAY', 'Explain how you can tell whether a sequence is arithmetic.', {}, {}, null);
  const now = Date.now();
  const assessment = (kind: 'CHAPTER_TEST' | 'MIDTERM' | 'QUIZ', title: string, opens: number, closes: number, items: { id: string }[]) =>
    db.assessment.create({ data: { schoolId: own.id, classId: classA.id, subjectId: subject.MATH001!.id, termId: term.id, authorId: teacher.id, kind, title, durationMinutes: 45, passMark: 50, opensAt: new Date(now + opens * 86_400_000), closesAt: new Date(now + closes * 86_400_000), published: true, showAnswers: true, questions: { create: items.map((x, position) => ({ questionId: x.id, position, marks: 5 })) } } });
  await assessment('CHAPTER_TEST', 'Sequences and logarithms test', -1, 30, questions);
  await assessment('QUIZ', 'Written practice', -1, 30, [questions[0]!, essay]);
  const midterm = await assessment('MIDTERM', 'Mathematics midterm', -20, -15, questions);
  for (const [i, s] of students.slice(0, 12).entries()) {
    const right = [4, 3, 2, 1][i % 4]!;
    await db.attempt.create({
      data: {
        assessmentId: midterm.id, studentId: s.id, number: 1, status: 'GRADED', layout: { questions: questions.map((x) => x.id), options: {} }, startedAt: new Date(now - 18 * 86_400_000), dueAt: new Date(now - 18 * 86_400_000 + 2_700_000), submittedAt: new Date(now - 18 * 86_400_000 + 1_800_000),
        marks: right * 5, maxMarks: 20, percentage: right * 25, passed: right >= 2, answers: { create: questions.map((x, n) => ({ questionId: x.id, marks: n < right ? 5 : 0, correct: n < right })) },
      },
    });
  }

  // ── Timetable: past lessons with attendance, and the next four weeks ──
  for (const t of [teacher, teacher2]) await db.teacherAvailability.createMany({ data: [1, 2, 3, 4, 5, 6, 7].map((d) => ({ teacherId: t.id, day: d, startMin: 480, endMin: 1200 })) });
  for (let week = -3; week < 4; week++) {
    for (const [offset, code, t, at] of [[1, 'MATH001', teacher, 540], [2, 'CHEM002', teacher2, 840], [4, 'BIO003', teacher2, 540]] as const) {
      const date = addDays(today, week * 7 + offset);
      const past = date < today;
      const lesson = await db.lesson.create({ data: { classId: classA.id, subjectId: subject[code]!.id, teacherId: t.id, online: true, startsAt: kigaliTime(date, at), endsAt: kigaliTime(date, at + 60), status: past ? 'HELD' : 'SCHEDULED' } });
      if (past) await db.attendance.createMany({ data: students.slice(0, 12).map((s, i) => ({ lessonId: lesson.id, studentId: s.id, recordedById: t.id, status: i === 11 ? ('ABSENT' as const) : (i + week + offset) % 7 === 0 ? ('LATE' as const) : ('PRESENT' as const) })) });
    }
  }
  // ── Personal sessions: one paid, and two that wait for the teachers ──
  const personal = async (i: number, t: { id: string }, code: string, days: number, at: number, topic: string, admitted: boolean) => {
    const student = students[i]!;
    const date = addDays(today, days);
    const s = await db.personalSession.create({ data: { studentId: student.id, subjectId: subject[code]!.id, teacherId: t.id, topic, price: 5_000, startsAt: kigaliTime(date, at), endsAt: kigaliTime(date, at + 120), ...(admitted ? { status: 'ADMITTED', decidedById: t.id, decidedAt: new Date() } : {}) } });
    if (!admitted) return;
    const reference = `DEMOSESSION${i}`;
    await db.ledgerEntry.create({ data: { studentId: student.id, sessionId: s.id, kind: 'CHARGE', amount: 5_000, reference: `SESSION:${s.id}`, description: `Personal session, ${subject[code]!.name}`, createdById: t.id } });
    const claim = await db.paymentClaim.create({ data: { studentId: student.id, sessionId: s.id, amount: 5_000, channel: 'EKASH', reference, paidAt: new Date(), status: 'VERIFIED', submittedById: student.userId, reviewedById: accountant.id, reviewedAt: new Date() } });
    const entry = await db.ledgerEntry.create({ data: { studentId: student.id, sessionId: s.id, kind: 'PAYMENT', amount: 5_000, channel: 'EKASH', reference, claimId: claim.id, description: `Payment by eKash, personal session of ${subject[code]!.name}`, createdById: accountant.id } });
    await db.receipt.create({ data: { entryId: entry.id, number: `RCT-DEMO-S${String(i).padStart(4, '0')}` } });
  };
  await personal(0, teacher, 'MATH001', 2, 840, 'I do not understand the sum of a geometric series.', true);
  await personal(0, teacher2, 'CHEM002', 3, 600, 'Please explain electron configuration again.', false);
  await personal(1, teacher, 'MATH001', 3, 840, 'Practice with logarithm equations.', false);

  // ── Agreements, documents, the monthly class and a certificate ──
  for (const audience of ['STUDENT', 'TEACHER', 'STAFF'] as const) {
    const agreement = await db.agreement.findFirstOrThrow({ where: { audience }, orderBy: { version: 'desc' } });
    const signers = audience === 'STUDENT' ? students.slice(1, 8).map((s) => s.userId) : audience === 'TEACHER' ? [teacher2.id] : [accountant.id];
    for (const u of await db.user.findMany({ where: { id: { in: signers } } })) await db.agreementSignature.create({ data: { agreementId: agreement.id, userId: u.id, fullName: u.fullName } });
  }
  for (const [kind, title, forStaff, lines] of [
    ['PROCEDURE', 'Demo procedure: receiving a new student', true, ['1. Check the documents in the platform.', '2. Accept or reject each document.', '3. Approve the application and tell the student how to pay.']],
    ['POLICY', 'Demo policy: use of the computer room', true, ['Invented text that shows how a policy looks in the documents area.']],
    ['TEMPLATE', 'Demo template: letter to a parent', false, ['Dear parent,', '[Write the message here.]', 'Yours faithfully,']],
  ] as const) {
    const bytes = await pdf(title, [...lines]);
    const doc = await db.officeDocument.create({ data: { kind, title, forStaff, description: 'Invented for the demo', fileName: `${title.toLowerCase().replace(/\W+/g, '-')}.pdf`, mime: 'application/pdf', size: bytes.length, storageKey: await put(storage, 'office', bytes), sha256: sha256(bytes), uploadedById: admin.id } });
    if (!forStaff) await db.officeDocumentShare.create({ data: { documentId: doc.id, userId: teacher.id, sharedById: admin.id } });
  }
  const meeting = { schoolId: own.id, title: 'Monthly class at the office', place: 'LearnHub office, Kicukiro', createdById: head.id };
  const saturday = (from: string) => { let d = from; while (new Date(`${d}T00:00:00Z`).getUTCDay() !== 6) d = addDays(d, 1); return d; };
  const past = saturday(addDays(today, -20));
  const held = await db.officeClass.create({ data: { ...meeting, startsAt: kigaliTime(past, 540), endsAt: kigaliTime(past, 840) } });
  await db.officeAttendance.createMany({ data: students.slice(0, 12).map((s, i) => ({ officeClassId: held.id, studentId: s.id, recordedById: affairs.id, status: i % 6 === 5 ? ('ABSENT' as const) : ('PRESENT' as const) })) });
  await db.officeClass.createMany({ data: monthlyDates(saturday(addDays(today, 8)), 3).map((d) => ({ ...meeting, startsAt: kigaliTime(d, 540), endsAt: kigaliTime(d, 840) })) });
  const first = await db.student.findUniqueOrThrow({ where: { id: students[0]!.id } });
  await db.certificate.create({ data: { number: 'CERT-DEMO-00001', studentId: first.id, kind: 'YEAR', issuedById: affairs.id, data: { kind: 'YEAR', student: 'Demo Student 01', registrationNumber: first.registrationNumber, school: own.name, course: mcb.name, subjects: [], period: 'demo', started: null, completed: 'an invented date', average: null, lessons: 0, tests: 1, headName: 'Demo Head Teacher' } } });

  console.log(`Demo data is loaded: 2 schools, ${students.length + 1} students, 9 staff.${password ? '' : ' Accounts have random passwords; use the demo role switcher.'}`);
}

async function put(storage: Storage, folder: string, bytes: Buffer): Promise<string> {
  const key = `${folder}/${randomUUID()}`;
  await mkdir(dirname(storage.path(key)), { recursive: true });
  await writeFile(storage.path(key), bytes);
  return key;
}

/** An invented head and shoulders, so that no real face is in the demo. */
async function silhouette(i: number): Promise<Buffer> {
  const [r, g, b] = [[0, 31, 84], [0, 95, 204], [201, 95, 0], [91, 100, 117]][i % 4]!;
  const inside = 'lt(hypot(X-150,Y-140),62)+lt(hypot((X-150)/1.1,Y-385),150)';
  return frame(['-f', 'lavfi', '-i', 'color=c=0xE8ECF5:s=300x360,format=rgb24', '-vf', `geq=r='if(${inside},${r},232)':g='if(${inside},${g},236)':b='if(${inside},${b},245)'`, '-frames:v', '1']);
}

async function frame(args: string[]): Promise<Buffer> {
  const file = join(tmpdir(), `learnhub-${randomUUID()}.png`);
  execFileSync(ffmpegPath as unknown as string, ['-hide_banner', '-loglevel', 'error', ...args, file]);
  const bytes = await readFile(file);
  await rm(file);
  return bytes;
}

/** Twenty seconds in LearnHub colours, with the title where a Times New Roman font file is at hand. */
async function demoVideo(storage: Storage, title: string): Promise<string> {
  const key = `video-source/${randomUUID()}`;
  await mkdir(dirname(storage.path(key)), { recursive: true });
  const font = ['C:/Windows/Fonts/timesbd.ttf', '/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf'].find((f) => existsSync(f));
  const text = font ? `,drawtext=fontfile='${font.replace(':', '\\:')}':text='${title.replace(/[^\w ]/g, '')}':fontcolor=white:fontsize=68:x=(w-tw)/2:y=(h-th)/2` : '';
  execFileSync(ffmpegPath as unknown as string, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `gradients=s=1280x720:r=24:d=20:c0=0x001F54:c1=0x0B3B8C:c2=0x001F54:c3=0xC95F00:n=4:speed=0.02${text}`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-f', 'mp4', storage.path(key)]);
  return key;
}

function pdf(title: string, lines: string[]): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 60 });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  doc.font(TIMES_BOLD).fontSize(24).fillColor('#001F54').text(title).moveDown().font(TIMES).fontSize(14).fillColor('black');
  for (const line of lines) doc.text(line).moveDown(0.6);
  return new Promise((resolve) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.end();
  });
}
