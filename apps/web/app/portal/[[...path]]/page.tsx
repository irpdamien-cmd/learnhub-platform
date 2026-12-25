'use client';
import { useParams } from 'next/navigation';
import * as admin from '@/components/portal/admin';
import { Exam } from '@/components/portal/exam';
import { Manual } from '@/components/portal/manual';
import * as home from '@/components/portal/home';
import * as office from '@/components/portal/office';
import * as records from '@/components/portal/records';
import * as school from '@/components/portal/school';
import * as sessions from '@/components/portal/sessions';
import * as student from '@/components/portal/student';
import * as teaching from '@/components/portal/teaching';
import { Page } from '@/components/ui';

const PAGES: Record<string, React.ComponentType> = {
  '': home.Home, messages: home.Messages, account: home.Account, help: Manual,
  application: student.Application, library: student.Library, tests: student.Tests, fees: student.Fees, 'my-reports': student.MyReports,
  applications: office.Applications, students: office.Students, payments: office.Payments, accounts: office.Accounts, finance: office.FinanceOverview, corrections: office.Corrections, enquiries: office.Enquiries,
  materials: teaching.Materials, questions: teaching.Questions, assessments: teaching.AssessmentList, 'assessments/new': teaching.NewAssessment, 'exam-reviews': teaching.ExamReviews,
  sessions: sessions.Sessions, timetable: school.Timetable, classes: school.Classes, reports: school.Reports,
  weekly: records.Weekly, agreement: records.Agreement, agreements: records.Agreements, documents: records.Documents, certificates: records.Certificates, 'my-certificate': records.MyCertificate, 'office-classes': records.MonthlyClasses, marks: records.MarkSheet,
  schools: admin.Schools, staff: admin.Staff, catalogue: admin.Catalogue, prices: admin.Prices, settings: admin.SettingsPage, history: admin.History, system: admin.System,
};
const DETAILS: Record<string, (p: { id: string }) => React.ReactNode> = {
  library: student.Lesson, tests: student.Result, exam: Exam, applications: office.ApplicationDetail, accounts: office.AccountDetail, assessments: teaching.AssessmentDetail, marking: teaching.Marking, live: school.Live, session: sessions.SessionRoom, register: school.Register, weekly: records.Weekly, certificates: records.PrepareCertificate, 'office-classes': records.OfficeRegister,
};

export default function Portal() {
  const path = (useParams().path as string[] | undefined) ?? [];
  const Simple = PAGES[path.join('/')];
  if (Simple) return <Simple key={path.join('/')} />;
  const Detail = path.length === 2 && /^[0-9a-f-]{36}$/.test(path[1]!) ? DETAILS[path[0]!] : undefined;
  if (Detail) return <Detail key={path[1]} id={path[1]!} />;
  return <Page title="There is no page at this address"><p>Choose a page from the menu.</p></Page>;
}
