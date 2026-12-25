'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { word } from '@/lib/api';
import { Page, Panel } from '../ui';
import { useMe } from './shell';

/** Lesson templates for teachers. The files are in apps/web/public/templates. */
export const TEMPLATES: [file: string, name: string, what: string][] = [
  ['LearnHub-lesson-slides.pptx', 'Lesson slides (PowerPoint)', 'Title, objectives, explanation, worked example, class activity, summary and homework slides in LearnHub colours.'],
  ['LearnHub-lesson-plan.docx', 'Lesson plan (Word)', 'Subject, class, duration, objectives, materials, the steps of the lesson with timing, assessment and reflection.'],
  ['LearnHub-lesson-notes.docx', 'Lesson notes for students (Word)', 'Notes students read after the video: key ideas, examples, practice questions and answers kept for the teacher.'],
  ['LearnHub-test-paper.docx', 'Test or exam paper (Word)', 'Cover page with instructions and marks, then sections for questions. Keep the marking guide separate.'],
];

type Part = [title: string, steps: ReactNode[]];

const EVERYONE: Part[] = [
  ['Signing in', [
    'Open the LearnHub website and choose Sign in. Type your email and password.',
    'The first time, LearnHub asks you to choose your own password. Use at least 10 characters with a number or symbol, and do not share it.',
    'Staff accounts also use a 6-digit sign-in code from an authenticator app, such as Google Authenticator. Scan the square LearnHub shows the first time, then type the code each time you sign in.',
    'Forgot your password? Choose Forgot your password on the sign-in page and follow the link sent to your email.',
  ]],
  ['Messages and reminders', [
    'Messages, at the top of every page, shows what LearnHub sent you: lessons starting soon, tests, payments, decisions and changes. The same messages go to your email.',
    'A number beside Messages shows how many you have not read yet.',
  ]],
  ['Your account', [
    'My account shows your details, lets you change your password and lists the devices where you are signed in. Sign out of any device you do not recognise.',
    'My agreement shows the LearnHub agreement. Read it and sign it when LearnHub asks you to.',
    'Weekly report gives a summary of your week that you can download.',
  ]],
];

const BY_ROLE: Record<string, Part[]> = {
  STUDENT: [
    ['Joining LearnHub', [
      'Create an account, confirm your email, then fill in My application: who you are, your school, your course and, if you want, only the subjects you need, for example to repeat one subject.',
      'Upload the papers LearnHub asks for. Papers marked optional can be left out.',
      'After LearnHub accepts your application, pay the registration fee. Your student ID is created as soon as the accountant confirms your first payment.',
    ]],
    ['Paying', [
      'My fees shows what you owe, what you paid and when the next payment is due. LearnHub reminds you by message and email 3 days before a payment is due and again if it is late.',
      'Pay with eKash (*182*1*2#) to the LearnHub account. Always write your student ID as the payment reference, then add the payment in My fees with its reference so the accountant can confirm it.',
      'You can download a receipt for every confirmed payment.',
    ]],
    ['Learning', [
      'Lessons lists your subjects. Each lesson starts with its video, then the notes and materials. Mark a lesson as done when you finish it.',
      'Timetable shows your live classes. Join an online class from there when it starts.',
      'Tests and exams lists your tests. Some tests use the camera; LearnHub tells you before you start.',
      'Personal sessions lets you book a 2-hour session with a teacher of your subject. It is paid apart from the term fees.',
      'My reports shows your school reports, and My certificate shows your certificate once Student Affairs issues it.',
    ]],
  ],
  TEACHER: [
    ['Preparing lessons', [
      'Videos and materials: choose the subject and chapter, then add a lesson. Give a YouTube link (Unlisted video on the LearnHub channel) or upload the video, and add notes and files.',
      'A lesson reaches students only after the head teacher approves it. You get a message when it is approved or sent back.',
      'Use the lesson templates at the top of this page for your slides, lesson plan, notes and test papers. They are also on your Home page.',
    ]],
    ['Teaching', [
      'Timetable shows your classes. Open a lesson to start the online class or to take the register.',
      'Personal sessions lists sessions students booked with you. Admit a session to confirm it, or say why you cannot take it.',
      'Monthly class shows the classes at the office.',
    ]],
    ['Tests and marks', [
      'Question bank keeps your questions for later tests.',
      'Tests and marks: create a test, choose the class, the time it opens and closes and the pass mark, then publish it. Mark written answers there.',
      'School report marks is where you enter the marks that go into school reports.',
      'Exam reviews shows tests where the camera noted something. Look at the evidence before you decide; nothing is punished automatically.',
    ]],
  ],
  HEAD_OF_SCHOOL: [
    ['Your school', [
      'Home shows the numbers for your school only: students, classes, teachers, payments and what waits for you.',
      'Applications: open each application, check the papers and accept it, ask for more papers or refuse it with a reason.',
      'Students lists the students of your school. Open a student to put them in a class or to choose only some subjects for them.',
      'Classes and teachers: make classes and say which teacher teaches which subject in each class.',
    ]],
    ['Teaching quality', [
      'Videos and materials: approve the lessons teachers send, or send them back with a note.',
      'Tests and marks and Exam reviews let you follow tests and look at camera notes.',
      'Academic reports: prepare the school reports from the marks, check them, then release them to students. You sign your school’s reports.',
    ]],
    ['Money', ['Student accounts shows what each student of your school paid and owes. Only the accountant confirms payments.']],
  ],
  ACCOUNTANT: [
    ['Confirming payments', [
      'Payments lists the payments students added, with the reference they gave. Check each one against the bank or eKash statement before you confirm it. Never confirm a payment you cannot find on the statement.',
      'When you confirm a student’s first payment, LearnHub creates the student ID by itself and opens the student’s lessons.',
      'Every confirmed payment gets a receipt with a number.',
    ]],
    ['Following up', [
      'Student accounts: search by student ID or name to see what a student paid, owes and the full history.',
      'Every day LearnHub sends you a message and an email with the students who are late and those who must pay within 3 days, with their student IDs.',
      'Money overview shows the totals by school and term.',
      'Corrections: if a confirmed payment is wrong, ask for a correction with the reason. Only the Main Administrator can approve it.',
    ]],
  ],
  STUDENT_AFFAIRS: [
    ['Students', [
      'Students lists every student with their student ID, class and status.',
      'Signed agreements shows who signed the LearnHub agreement.',
      'Certificates: prepare a certificate from the student’s results, check it and issue it. The student can then see it, and you can download it.',
      'Monthly class: plan the classes at the office and take the register.',
      'Documents holds the templates, procedures and policies the administrator shared with you.',
    ]],
  ],
  MAIN_ADMIN: [
    ['Setting up', [
      'Schools: add each school, say if it is LearnHub’s own school or a partner school, and choose its head teacher.',
      'Staff accounts: add head teachers, teachers, accountants and Student Affairs. Each person gets an email to choose their password. You can suspend an account or reset its sign-in code.',
      'Courses and calendar: courses, subjects, years and terms. Fees and billing: prices per school kind and kind of student.',
      'Settings: email, payment details, reminders and security.',
    ]],
    ['Watching over LearnHub', [
      'Change history shows every important change, who made it and when.',
      'Corrections: approve or refuse the corrections the accountant asks for. Only you can change a confirmed payment or a student ID.',
      'Documents: upload templates, procedures and policies and choose who can read them.',
      'System and tests shows the health of the system, the backups and the latest test results. Remove demo students lets you delete the invented test students before going live.',
    ]],
  ],
};

export function Manual() {
  const { me } = useMe();
  const parts = [...(BY_ROLE[me.role] ?? []), ...EVERYONE];
  const teacher = me.role === 'TEACHER' || me.permissions.includes('content.create');
  return (
    <Page title="User manual" intro={`How to use LearnHub as ${/^[aeiou]/i.test(word(me.role)) ? 'an' : 'a'} ${word(me.role).toLowerCase()}. Print it or save it as PDF with the button on this page.`} actions={<button type="button" className="btn quiet" onClick={() => print()}>Print or save as PDF</button>}>
      {teacher && (
        <Panel title="Lesson templates">
          <p>Download a template, fill it in on your computer, then add it to the lesson in <Link href="/portal/materials">Videos and materials</Link>.</p>
          <ul className="grid gap-2">{TEMPLATES.map(([file, name, what]) => <li key={file}><a href={`/templates/${file}`} download>{name}</a>. {what}</li>)}</ul>
        </Panel>
      )}
      {parts.map(([title, steps]) => (
        <Panel key={title} title={title}><ol className="grid list-decimal gap-2 pl-6">{steps.map((s, i) => <li key={i}>{s}</li>)}</ol></Panel>
      ))}
      <Panel title="Need help?"><p>Write to info.learnhub@gmail.com with your name, your role and what you were trying to do.</p></Panel>
    </Page>
  );
}
