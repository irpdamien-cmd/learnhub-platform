import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { hashPassword } from './auth.js';
import { audit, type Db, sha256 } from './common.js';
import { config } from './config.js';
import { DEMO_DOMAIN } from './demo.js';
import { Finance } from './finance.js';
import { Notifier } from './notifications.js';
import { Settings } from './settings.js';

/**
 * Creates the real accounts of a school from a file kept off GitHub, for example .data/accounts.json.
 * Each person gets the first password written in the file and must choose their own at the first sign-in.
 * People who already have an account are left as they are, so the file can be run again safely.
 *
 * The file may also ask for test students. They use the demo email domain, so
 * "Remove demo students" deletes them before going live, and they are refused in production.
 */
const file = z.object({
  schools: z.array(z.object({ code: z.string().regex(/^[A-Z0-9]{2,12}$/), name: z.string().min(2).max(120), kind: z.enum(['OWN', 'PARTNER']).default('PARTNER'), district: z.string().max(80).optional() })).default([]),
  people: z.array(z.object({
    email: z.email().transform((e) => e.toLowerCase()), fullName: z.string().min(2).max(120), password: z.string().min(8).max(128),
    role: z.enum(['MAIN_ADMIN', 'HEAD_OF_SCHOOL', 'ACCOUNTANT', 'STUDENT_AFFAIRS', 'TEACHER']), school: z.string().nullable().default(null),
    /** For a teacher: subject codes, taught in every class of the school whose course has the subject. */
    teaches: z.array(z.string()).default([]),
  })).default([]),
  testStudents: z.object({
    password: z.string().min(8).max(128), name: z.string().min(2).max(120),
    list: z.array(z.object({
      email: z.string().regex(/^[a-z0-9._-]+$/), school: z.string(), course: z.string(), learnerType: z.enum(['PRIMARY', 'SECONDARY', 'PRIVATE_CANDIDATE', 'PROFESSIONAL']),
      /** Subject codes when the student takes only some subjects. */
      only: z.array(z.string()).default([]),
      /** Leave the fees unpaid, to see reminders. */
      unpaid: z.boolean().default(false),
    })),
  }).optional(),
}).strict();

export async function createAccounts(db: Db, path: string): Promise<void> {
  const input = file.parse(JSON.parse(await readFile(path, 'utf8')));
  const settings = new Settings(db);
  const finance = new Finance(db, settings, new Notifier(db, settings));

  for (const s of input.schools) {
    const found = await db.school.findUnique({ where: { code: s.code } });
    if (found) { console.log(`School ${s.name}: already there`); continue; }
    await db.school.create({ data: { code: s.code, name: s.name, kind: s.kind, district: s.district ?? null } });
    console.log(`School ${s.name}: created`);
  }
  const school = async (code: string | null) => (code ? (await db.school.findUniqueOrThrow({ where: { code } })).id : null);
  const year = await db.academicYear.findFirst({ where: { current: true }, include: { terms: { orderBy: { number: 'asc' } } } });

  for (const p of input.people) {
    if (p.role === 'MAIN_ADMIN' ? p.school : !p.school && p.role !== 'ACCOUNTANT') throw new Error(`${p.email}: check the school`);
    let user = await db.user.findUnique({ where: { email: p.email } });
    if (user) console.log(`${p.email}: already has an account, left as it is`);
    else {
      user = await db.user.create({ data: { email: p.email, fullName: p.fullName, role: p.role, schoolId: await school(p.school), status: 'ACTIVE', passwordHash: await hashPassword(p.password), mustChangePassword: true } });
      await audit(db, null, 'user.created', 'User', user.id, { role: p.role, by: 'accounts file' });
      console.log(`${p.email}: created as ${p.role}`);
    }
    if (p.teaches.length && year && user.schoolId) {
      const subjects = await db.subject.findMany({ where: { code: { in: p.teaches } } });
      const missing = p.teaches.filter((c) => !subjects.some((s) => s.code === c));
      if (missing.length) console.log(`  No subject with code ${missing.join(', ')} in the catalogue`);
      for (const subject of subjects) {
        const classes = await db.classGroup.findMany({ where: { schoolId: user.schoolId, yearId: year.id, combination: { subjects: { some: { subjectId: subject.id } } } } });
        for (const c of classes) {
          await db.teacherAssignment.upsert({ where: { teacherId_subjectId_classId: { teacherId: user.id, subjectId: subject.id, classId: c.id } }, create: { teacherId: user.id, subjectId: subject.id, classId: c.id }, update: {} });
        }
        console.log(`  Teaches ${subject.name} in ${classes.length} class(es)`);
      }
    }
  }

  if (!input.testStudents) return;
  if (config.APP_ENV === 'production') throw new Error('Test students are not allowed in production');
  if (!year?.terms[0]) throw new Error('Test students need a current academic year with terms');
  const term = year.terms[0];
  const { password, name, list } = input.testStudents;
  const passwordHash = await hashPassword(password);
  const accountant = await db.user.findFirst({ where: { role: 'ACCOUNTANT', status: 'ACTIVE' }, orderBy: { createdAt: 'asc' } });
  const admin = await db.user.findFirstOrThrow({ where: { role: 'MAIN_ADMIN' }, orderBy: { createdAt: 'asc' } });
  for (const t of list) {
    const email = `${t.email}${DEMO_DOMAIN}`;
    if (await db.user.findUnique({ where: { email } })) { console.log(`${email}: already there`); continue; }
    const schoolId = (await school(t.school))!;
    const combination = await db.combination.findUniqueOrThrow({ where: { code: t.course }, include: { subjects: { include: { subject: true } } } });
    const only = combination.subjects.filter((x) => t.only.includes(x.subject.code)).map((x) => x.subjectId);
    if (only.length !== t.only.length) throw new Error(`${email}: a subject in "only" is not part of ${t.course}`);
    // One online class for each school and course, made the first time it is needed.
    const className = `${combination.code} Online (test)`;
    const klass = await db.classGroup.findFirst({ where: { schoolId, yearId: year.id, name: className } })
      ?? await db.classGroup.create({ data: { schoolId, yearId: year.id, combinationId: combination.id, name: className, programme: 'ONLINE', capacity: 60 } });
    // Teachers of the school who teach a subject of this course get this class too.
    const teachers = await db.teacherAssignment.findMany({ where: { class: { schoolId, yearId: year.id }, subjectId: { in: combination.subjects.map((x) => x.subjectId) } }, distinct: ['teacherId', 'subjectId'] });
    for (const a of teachers) await db.teacherAssignment.upsert({ where: { teacherId_subjectId_classId: { teacherId: a.teacherId, subjectId: a.subjectId, classId: klass.id } }, create: { teacherId: a.teacherId, subjectId: a.subjectId, classId: klass.id }, update: {} });

    const user = await db.user.create({
      data: {
        email, fullName: name, role: 'STUDENT', status: 'ACTIVE', passwordHash,
        application: { create: { schoolId, combinationId: combination.id, programme: 'ONLINE', status: 'APPROVED', learnerType: t.learnerType, subjectIds: only, reference: `APP-TEST-${sha256(email).slice(0, 8).toUpperCase()}`, submittedAt: new Date(), decidedAt: new Date(), decidedById: admin.id, noticeAccepted: true } },
      },
    });
    const student = await db.student.create({ data: { userId: user.id, learnerType: t.learnerType, schoolId, combinationId: combination.id, classId: klass.id, subjectIds: only } });
    const number = await db.$transaction(async (tx) => {
      await finance.billTerm(tx, student.id, term.id, admin.id);
      if (!t.unpaid) {
        const { totalFees } = await finance.summary(tx, student.id);
        const reference = `TEST${sha256(email).slice(0, 6).toUpperCase()}`;
        const claim = await tx.paymentClaim.create({ data: { studentId: student.id, amount: totalFees, channel: 'EKASH', reference, paidAt: new Date(), status: 'VERIFIED', submittedById: user.id, reviewedById: accountant?.id ?? admin.id, reviewedAt: new Date() } });
        const entry = await tx.ledgerEntry.create({ data: { studentId: student.id, kind: 'PAYMENT', amount: totalFees, channel: 'EKASH', reference, claimId: claim.id, description: 'Test payment by eKash', createdById: accountant?.id ?? admin.id } });
        await tx.receipt.create({ data: { entryId: entry.id, number: `RCT-TEST-${sha256(email).slice(0, 6).toUpperCase()}` } });
      }
      return finance.registerIfReady(tx, student.id, null);
    }, { timeout: 60_000 });
    console.log(`${email}: ${t.school} ${t.course}${t.only.length ? ` (${t.only.join(', ')} only)` : ''}, student ID ${number ?? 'not yet: fees unpaid'}`);
  }
}
