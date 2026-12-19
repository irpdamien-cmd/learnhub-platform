import type { Db, Tx } from './common.js';
import type { Audience, RoleName } from './generated/prisma/enums.js';

export const audienceOf = (role: RoleName): Audience => (role === 'STUDENT' ? 'STUDENT' : role === 'TEACHER' ? 'TEACHER' : 'STAFF');

/** The text a person is asked to accept now, with their signature if they already gave it. */
export async function currentAgreement(db: Tx, user: { id: string; role: RoleName }) {
  const agreement = await db.agreement.findFirst({ where: { audience: audienceOf(user.role) }, orderBy: { version: 'desc' }, include: { signatures: { where: { userId: user.id } } } });
  if (!agreement) return null;
  const { signatures, createdById: _, ...rest } = agreement;
  return { ...rest, signature: signatures[0] ?? null };
}

/**
 * First versions, written from LearnHub's own 2025 student contract, tutor contract and compliance
 * document. Amounts are not repeated here, because the prices changed after those papers were written.
 * A line that starts with # is a heading.
 */
export const FIRST_AGREEMENTS: { audience: Audience; title: string; body: string }[] = [
  {
    audience: 'STUDENT', title: 'Student agreement',
    body: `# 1. Purpose
This agreement is between LEARNHUB Ltd and the student named in this account. LearnHub helps private candidates to learn anywhere and at any time, and to prepare for the national examinations.
# 2. What LearnHub gives
The student receives video lessons, notes and other learning materials, assessments at the end of units, online and physical classes, and reports of progress. A certificate is given after successful completion and full payment.
# 3. Payment
The student pays the registration fee and the school fees shown in the fees page of this account, in full or by the instalments shown there. Every payment carries the student ID as its reference and counts once the accounts office has confirmed it.
# 4. What the student does
The student attends classes, including the monthly class at the office, completes the assessments, behaves with discipline and honesty, and uses the platform responsibly. The account is personal and is not shared. Videos and materials are not copied, sold or published.
# 5. What LearnHub does
LearnHub keeps the courses available, supports the student, and protects personal data under Law No. 058/2021 of 13/10/2021 relating to the protection of personal data and privacy.
# 6. Withdrawal and refunds
A student who withdraws before the course starts may ask for 80% of the fees back. Fees are not refunded after one month from the start of the course. A transfer needs approval.
# 7. Discipline
Copying the work of others and cheating in assessments may lead to suspension.
# 8. End of the agreement
LearnHub may end this agreement if the student seriously breaks it. The student may end it in writing.
# 9. Disagreements
Both sides first try to settle a disagreement in a friendly way. If that fails, it goes to the competent authority or court in Rwanda.
# 10. Signature
By choosing "I agree", the student signs this agreement. LearnHub records the name, date and time. A parent or guardian should read it together with a student under 18.`,
  },
  {
    audience: 'TEACHER', title: 'Teacher agreement',
    body: `# 1. Purpose
This agreement sets out how a teacher works on the LearnHub platform. It adds to the employment or service contract signed with the school and does not replace it. Pay and working time are in that contract.
# 2. Teaching materials
The teacher prepares a summary, a presentation and notes for each chapter, has the materials approved before recording, and records the video lessons of each approved chapter within the length set in the platform. The teacher also prepares the assessment at the end of each unit.
# 3. Quality
Lessons follow the frameworks of MINEDUC, NESA and RTB, use clear language, and include examples that respect every learner.
# 4. Classes and marks
The teacher gives the planned classes, including the monthly class at the office, records attendance on the same day, and marks fairly and on time.
# 5. Ownership
Materials made for LearnHub belong to LearnHub. They are not sold, shared or published elsewhere without written permission.
# 6. Confidentiality
Student information, examination questions and answers are confidential. Personal data is used only for teaching and is protected under Law No. 058/2021 of 13/10/2021.
# 7. End of the agreement
Either side may end this agreement as the signed contract and the labour law of Rwanda provide. Confidentiality and ownership continue afterwards.
# 8. Disagreements
Both sides first try to settle a disagreement in a friendly way. If that fails, it goes to the labour inspector or the competent court in Rwanda.
# 9. Signature
By choosing "I agree", the teacher signs this agreement. LearnHub records the name, date and time.`,
  },
  {
    audience: 'STAFF', title: 'Staff agreement on confidentiality and use of the platform',
    body: `# 1. Purpose
This agreement applies to administrators, heads of school, accountants and student affairs officers who use the LearnHub platform. It adds to the contract signed with the school and does not replace it.
# 2. Student information
Personal data, documents, marks and payments are confidential. Staff open them only when their work needs it, and protect them under Law No. 058/2021 of 13/10/2021 relating to the protection of personal data and privacy.
# 3. Honest records
Staff record only what is true. A payment is confirmed only after it is found in the official records. Marks, reports and certificates are never changed outside the steps in the platform.
# 4. Accounts
An account is personal. The password and the sign-in code are not shared, and the person signs out on shared computers. Important actions are kept in a history with the name of the person.
# 5. Documents
LearnHub documents shared in the platform are for work at LearnHub. They are passed on only with permission.
# 6. End of work
Access ends when the person leaves. Confidentiality continues afterwards.
# 7. Signature
By choosing "I agree", the person signs this agreement. LearnHub records the name, date and time.`,
  },
];

/** Adds a first version where none exists. Later versions are written by the Main Administrator. */
export async function loadAgreements(db: Db): Promise<void> {
  for (const a of FIRST_AGREEMENTS) {
    if (!(await db.agreement.findFirst({ where: { audience: a.audience } }))) await db.agreement.create({ data: { ...a, version: 1 } });
  }
}
