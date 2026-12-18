'use client';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { api, type Query, useGet, word } from '@/lib/api';
import { ThemeButton } from '../theme';
import { Load } from '../ui';

export interface Me {
  id: string; email: string; fullName: string; phone: string | null; role: string; mfaEnabled: boolean; permissions: string[];
  school: { id: string; name: string; kind: string } | null; student: { id: string; status: string; registrationNumber: string | null } | null; application: { id: string; status: string } | null;
}
const MeContext = createContext<{ me: Me; reload: () => Promise<void> } | null>(null);
export const useMe = () => useContext(MeContext)!;

/** Each link shows only to people whose account may use the page. The API checks again on every request. */
const NAV: [path: string, label: string, show: (m: Me) => boolean][] = [
  ['', 'Home', () => true],
  ['application', 'My application', (m) => !!m.application && m.student?.status !== 'ACTIVE'],
  ['library', 'Lessons', (m) => m.student?.status === 'ACTIVE'],
  ['tests', 'Tests and exams', (m) => m.student?.status === 'ACTIVE'],
  ['fees', 'My fees', (m) => !!m.student],
  ['my-reports', 'My reports', (m) => m.student?.status === 'ACTIVE'],
  ['applications', 'Applications', (m) => m.permissions.includes('applications.review')],
  ['students', 'Students', (m) => m.permissions.includes('students.view')],
  ['payments', 'Payments', (m) => m.permissions.includes('finance.view')],
  ['accounts', 'Student accounts', (m) => m.permissions.includes('finance.view')],
  ['finance', 'Money overview', (m) => m.permissions.includes('finance.totals')],
  ['corrections', 'Corrections', (m) => m.permissions.includes('finance.request_adjustment')],
  ['materials', 'Lesson materials', (m) => m.permissions.includes('content.create') || m.permissions.includes('content.approve')],
  ['questions', 'Question bank', (m) => m.permissions.includes('assessments.create')],
  ['assessments', 'Tests and marks', (m) => m.permissions.includes('assessments.create') || m.permissions.includes('marks.view')],
  ['exam-reviews', 'Exam reviews', (m) => m.permissions.includes('integrity.review')],
  ['timetable', 'Timetable', (m) => m.student?.status === 'ACTIVE' || m.permissions.includes('attendance.view') || m.permissions.includes('timetable.manage')],
  ['classes', 'Classes and teachers', (m) => m.permissions.includes('classes.manage')],
  ['reports', 'Academic reports', (m) => m.permissions.includes('reports.prepare')],
  ['enquiries', 'Enquiries', (m) => m.role === 'MAIN_ADMIN' || (m.permissions.includes('applications.review') && m.school?.kind === 'OWN')],
  ['schools', 'Schools', (m) => m.permissions.includes('schools.manage')],
  ['staff', 'Staff accounts', (m) => m.permissions.includes('users.manage')],
  ['catalogue', 'Courses and calendar', (m) => m.permissions.includes('catalogue.manage')],
  ['prices', 'Fees and billing', (m) => m.permissions.includes('fees.manage')],
  ['settings', 'Settings', (m) => m.permissions.includes('settings.manage')],
  ['history', 'Change history', (m) => m.permissions.includes('audit.view')],
  ['system', 'System and tests', (m) => m.permissions.includes('system.view')],
];

export function Shell({ children }: { children: ReactNode }) {
  const q = useGet<Me>('/auth/me');
  return <Load q={q}>{(me) => <Frame me={me} q={q}>{children}</Frame>}</Load>;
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
          {NAV.filter(([, , show]) => show(me)).map(([p, label]) => {
            const href = p ? `/portal/${p}` : '/portal';
            const here = p ? path === href || path.startsWith(`${href}/`) : path === href;
            return <Link key={p} href={href} aria-current={here ? 'page' : undefined}>{label}</Link>;
          })}
          <hr />
          <Link href="/portal/account" aria-current={path === '/portal/account' ? 'page' : undefined}>My account</Link>
          <ThemeButton />
          <button type="button" className="btn quiet" onClick={async () => { await api('POST', '/auth/logout', {}).catch(() => {}); location.href = '/login'; }}>Sign out</button>
        </nav>
        <main id="main">{children}</main>
      </div>
    </MeContext>
  );
}
