'use client';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { createContext, Fragment, type ReactNode, useContext, useEffect, useState } from 'react';
import { api, type Query, useGet, word } from '@/lib/api';
import { ThemeButton } from '../theme';
import { Form, Load } from '../ui';

export interface Me {
  id: string; email: string; fullName: string; phone: string | null; role: string; mfaEnabled: boolean; mustChangePassword: boolean; permissions: string[]; hasPhoto: boolean; agreementDue: boolean; sharedDocuments: number;
  school: { id: string; name: string; kind: string } | null; student: { id: string; status: string; registrationNumber: string | null } | null; application: { id: string; status: string } | null;
}
const MeContext = createContext<{ me: Me; reload: () => Promise<void> } | null>(null);
export const useMe = () => useContext(MeContext)!;

/** Each link shows only to people whose account may use the page. The API checks again on every request. */
type Item = [path: string, label: string, show: (m: Me) => boolean];
const GROUPS: [title: string, items: Item[]][] = [['', [
  ['', 'Home', () => true],
  ['application', 'My application', (m) => !!m.application && m.student?.status !== 'ACTIVE'],
  ['library', 'Lessons', (m) => m.student?.status === 'ACTIVE'],
  ['tests', 'Tests and exams', (m) => m.student?.status === 'ACTIVE'],
  ['sessions', 'Personal sessions', (m) => m.student?.status === 'ACTIVE'],
  ['fees', 'My fees', (m) => !!m.student],
  ['my-reports', 'My reports', (m) => m.student?.status === 'ACTIVE'],
  ['my-certificate', 'My certificate', (m) => m.student?.status === 'ACTIVE' || m.student?.status === 'COMPLETED'],
]], ['Students', [
  ['applications', 'Applications', (m) => m.permissions.includes('applications.review')],
  ['students', 'Students', (m) => m.permissions.includes('students.view')],
  ['certificates', 'Certificates', (m) => m.permissions.includes('certificates.manage')],
  ['agreements', 'Signed agreements', (m) => m.permissions.includes('students.records')],
  ['enquiries', 'Enquiries', (m) => m.role === 'MAIN_ADMIN' || (m.permissions.includes('applications.review') && m.school?.kind === 'OWN')],
]], ['Money', [
  ['payments', 'Payments', (m) => m.permissions.includes('finance.view')],
  ['accounts', 'Student accounts', (m) => m.permissions.includes('finance.view')],
  ['finance', 'Money overview', (m) => m.permissions.includes('finance.totals')],
  ['corrections', 'Corrections', (m) => m.permissions.includes('finance.request_adjustment')],
]], ['Teaching', [
  ['materials', 'Videos and materials', (m) => m.permissions.includes('content.create') || m.permissions.includes('content.approve')],
  ['questions', 'Question bank', (m) => m.permissions.includes('assessments.create')],
  ['assessments', 'Tests and marks', (m) => m.permissions.includes('assessments.create') || m.permissions.includes('marks.view')],
  ['marks', 'School report marks', (m) => m.permissions.includes('marks.view') || m.permissions.includes('reports.prepare')],
  ['reports', 'Academic reports', (m) => m.permissions.includes('reports.prepare')],
  ['exam-reviews', 'Exam reviews', (m) => m.permissions.includes('integrity.review')],
  ['timetable', 'Timetable', (m) => m.student?.status === 'ACTIVE' || m.permissions.includes('attendance.view') || m.permissions.includes('timetable.manage')],
  ['sessions', 'Personal sessions', (m) => m.role === 'TEACHER' || m.permissions.includes('sessions.view')],
  ['office-classes', 'Monthly class', (m) => m.student?.status === 'ACTIVE' || m.permissions.includes('attendance.view') || m.permissions.includes('calendar.manage')],
  ['classes', 'Classes and teachers', (m) => m.permissions.includes('classes.manage')],
]], ['Papers', [
  ['weekly', 'Weekly report', (m) => m.role !== 'STUDENT' || m.student?.status === 'ACTIVE'],
  ['documents', 'Documents', (m) => m.permissions.includes('documents.view') || m.permissions.includes('documents.manage') || m.sharedDocuments > 0],
  ['agreement', 'My agreement', () => true],
]], ['Administration', [
  ['schools', 'Schools', (m) => m.permissions.includes('schools.manage')],
  ['staff', 'Staff accounts', (m) => m.permissions.includes('users.manage')],
  ['catalogue', 'Courses and calendar', (m) => m.permissions.includes('catalogue.manage')],
  ['prices', 'Fees and billing', (m) => m.permissions.includes('fees.manage')],
  ['settings', 'Settings', (m) => m.permissions.includes('settings.manage')],
  ['history', 'Change history', (m) => m.permissions.includes('audit.view')],
  ['system', 'System and tests', (m) => m.permissions.includes('system.view')],
]]];

export function Shell({ children }: { children: ReactNode }) {
  const q = useGet<Me>('/auth/me');
  return <Load q={q}>{(me) => (me.mustChangePassword ? <FirstPassword me={me} done={q.reload} /> : <Frame me={me} q={q}>{children}</Frame>)}</Load>;
}

/** Someone who signs in with a first password from the administrator chooses their own before anything else. */
function FirstPassword({ me, done }: { me: Me; done: () => Promise<void> }) {
  return (
    <main id="main" className="first-password">
      <Image src="/logo.png" alt="LearnHub" width={64} height={64} />
      <h1>Choose your own password</h1>
      <p>Welcome, {me.fullName}. You signed in with the first password LearnHub gave you. Choose a new password that only you know. You will use it from now on.</p>
      <Form button="Save my password" run={async (v) => { await api('POST', '/auth/password', v); await done(); }} fields={[
        { name: 'current', label: 'First password', type: 'password', auto: 'current-password' },
        { name: 'password', label: 'New password', type: 'password', auto: 'new-password', hint: 'At least 10 characters, with a number or symbol. It must be different from the first password.' },
      ]} />
      <button type="button" className="btn quiet justify-self-start" onClick={async () => { await api('POST', '/auth/logout', {}).catch(() => {}); location.href = '/login'; }}>Sign out</button>
    </main>
  );
}

function Frame({ me, q, children }: { me: Me; q: Query<Me>; children: ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const messages = useGet<{ unread: number }>('/notifications');
  useEffect(() => {
    setOpen(false);
    void messages.reload();
    // Only a change of page should do this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);
  if (path.startsWith('/portal/exam/')) return <MeContext value={{ me, reload: q.reload }}>{children}</MeContext>;
  const unread = messages.data?.unread ?? 0;
  return (
    <MeContext value={{ me, reload: q.reload }}>
      <div className="shell">
        <header className="shell-top">
          <button type="button" className="btn quiet menu" aria-expanded={open} aria-controls="nav" onClick={() => setOpen(!open)}>Menu</button>
          <Link href="/portal" className="shell-brand" aria-label="LearnHub home"><Image src="/logo.png" alt="" width={38} height={38} /><span>LearnHub</span></Link>
          <p>{me.fullName}<small>{word(me.role)}{me.school ? `, ${me.school.name}` : ''}</small></p>
          <Link className="btn quiet" href="/portal/messages">Messages{unread > 0 && <span className="count" aria-label={`${unread} new`}>{unread}</span>}</Link>
        </header>
        <nav id="nav" className={`shell-nav ${open ? 'open' : ''}`} aria-label="Portal">
          {GROUPS.map(([title, items]) => {
            const mine = items.filter(([, , show]) => show(me));
            return mine.length > 0 && <Fragment key={title}>{title && (title !== 'Teaching' || me.role !== 'STUDENT') && <h2>{title}</h2>}{mine.map(([p, label]) => {
              const href = p ? `/portal/${p}` : '/portal';
              const here = p ? path === href || path.startsWith(`${href}/`) : path === href;
              return <Link key={p} href={href} aria-current={here ? 'page' : undefined}>{label}</Link>;
            })}</Fragment>;
          })}
          <hr />
          <Link href="/portal/help" aria-current={path === '/portal/help' ? 'page' : undefined}>User manual</Link>
          <Link href="/portal/account" aria-current={path === '/portal/account' ? 'page' : undefined}>My account</Link>
          <ThemeButton />
          <button type="button" className="btn quiet" onClick={async () => { await api('POST', '/auth/logout', {}).catch(() => {}); location.href = '/login'; }}>Sign out</button>
        </nav>
        <main id="main">
          {me.agreementDue && path !== '/portal/agreement' && <div className="due"><p>Please read and sign your LearnHub agreement.</p><Link className="btn" href="/portal/agreement">Read and sign</Link></div>}
          {children}
        </main>
      </div>
    </MeContext>
  );
}
