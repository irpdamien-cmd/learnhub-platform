'use client';
import Link from 'next/link';
import { api, fmtDate, fmtDateTime, money, useGet, word } from '@/lib/api';
import { Act, Bars, Facts, Form, Load, Page, Panel, Table, Tag } from '../ui';
import { Blocks } from '../blocks';
import { TEMPLATES } from './manual';
import { PhotoPanel } from './records';
import { useMe } from './shell';
import { VideoCard } from './student';

/** Work that is waiting, with a link to the page where it is done. */
function Waiting({ items }: { items: [count: number | null | undefined, text: string, href: string][] }) {
  const open = items.filter(([n]) => n);
  return <Panel title="Waiting for you">{open.length ? <ul className="list">{open.map(([n, text, href]) => <li key={href}><Link href={`/portal/${href}`}>{text}</Link><strong>{n}</strong></li>)}</ul> : <p className="empty">Nothing is waiting. You are up to date.</p>}</Panel>;
}
const Lessons = ({ items }: { items: any[] }) => items.length
  ? <ul className="list">{items.map((l) => <li key={l.id}><span><strong>{l.subject.name}</strong>{l.class ? `, ${l.class.name}` : ''}</span><span>{fmtDateTime(l.startsAt)}</span></li>)}</ul>
  : <p className="empty">No class is planned.</p>;

export function Home() {
  const { me } = useMe();
  const q = useGet('/dashboard');
  return (
    <Page title={`Hello, ${me.fullName.split(' ')[0] === 'Demo' ? me.fullName : me.fullName.split(' ')[0]}`}>
      <Load q={q}>{(d) => (d.role === 'STUDENT' ? <StudentHome d={d} /> : d.role === 'TEACHER' ? <TeacherHome d={d} /> : <StaffHome d={d} />)}</Load>
    </Page>
  );
}

/** The next video to watch comes first: one that was started, or else the first that is not finished. */
function NextVideos() {
  const q = useGet<any[]>('/library');
  return (
    <Panel title="Your video lessons" actions={<Link href="/portal/library">All lessons</Link>}>
      <Load q={q}>{(rows) => {
        const videos = rows.filter((r) => r.kind === 'VIDEO');
        const left = videos.filter((v) => !v.progress?.completedAt).toSorted((a, b) => (b.progress?.seconds ? 1 : 0) - (a.progress?.seconds ? 1 : 0));
        const shown = [...left, ...videos.filter((v) => v.progress?.completedAt)].slice(0, 6);
        return shown.length ? <div className="videos">{shown.map((v) => <VideoCard key={v.id} m={v} where />)}</div> : <p className="empty">Your teachers have not published a video yet. We will tell you when one arrives.</p>;
      }}</Load>
    </Panel>
  );
}

function StudentHome({ d }: { d: any }) {
  const { me } = useMe();
  if (!d.student) {
    const s = me.application?.status;
    return <div className="note"><p>{s === 'DRAFT' ? 'Fill in your application to join LearnHub. You can stop and continue later.' : s === 'DOCUMENTS_REQUESTED' ? 'We need more documents from you.' : s === 'REJECTED' ? 'There is a decision on your application.' : 'We are checking your application. We will email you the decision.'}</p><Link className="btn" href="/portal/application">{s === 'DRAFT' ? 'Fill in my application' : 'See my application'}</Link></div>;
  }
  if (d.student.status === 'AWAITING_PAYMENT') return <div className="note good"><p>Your application is approved. Make the first payment to receive your registration number.</p><Link className="btn" href="/portal/fees">Go to my fees</Link></div>;
  if (d.student.status !== 'ACTIVE') return <div className="note wait"><p>Your learning account is {word(d.student.status).toLowerCase()}. Contact your school to find out more.</p></div>;
  const attended = Object.entries(d.attendance as Record<string, number>).filter(([k]) => k !== 'EXCUSED');
  const total = attended.reduce((n, [, c]) => n + c, 0);
  return (
    <>
      <section className="welcome"><div className="grow"><h2>{d.student.only ? `${d.progress.map((p: any) => p.name).join(', ')} only` : d.student.combination}</h2>{d.student.only && <p className="soft">{d.student.code}: {d.student.combination}</p>}<Facts items={[['Student ID', d.student.registrationNumber], ['Class', d.student.class ?? 'Your school will place you in a class soon'], ['Attendance', total ? `${Math.round(((total - (d.attendance.ABSENT ?? 0)) / total) * 100)}% of ${total} classes` : 'No class recorded yet']]} /></div><Blocks code={d.student.code} size="3.6rem" /></section>
      {!me.hasPhoto && <div className="note wait"><p>Add your photo, so your registration form is complete.</p><Link className="btn" href="/portal/account">Add my photo</Link></div>}
      {d.account.overdueAmount > 0 && <div className="note bad"><p>{money(d.account.overdueAmount)} is overdue.</p><Link className="btn" href="/portal/fees">Pay my fees</Link></div>}
      <NextVideos />
      <div className="cols">
        <Panel title="Next classes" actions={<Link href="/portal/timetable">Timetable</Link>}><Lessons items={d.lessons} /></Panel>
        <Panel title="Tests to do" actions={<Link href="/portal/tests">All tests</Link>}>{d.assessments.length ? <ul className="list">{d.assessments.map((a: any) => <li key={a.id}><span><strong>{a.title}</strong>, {a.subject.name}</span><span>Closes {fmtDateTime(a.closesAt)}</span></li>)}</ul> : <p className="empty">No test is waiting for you.</p>}</Panel>
        <Panel title="Personal sessions" actions={<Link href="/portal/sessions">{d.sessions.length ? 'My sessions' : 'Book a session'}</Link>}>{d.sessions.length ? <ul className="list">{d.sessions.map((s: any) => <li key={s.id}><span><strong>{s.subject.name}</strong>, {fmtDateTime(s.startsAt)}</span><Tag is={s.status} /></li>)}</ul> : <p className="empty">Book two hours alone with one of your teachers.</p>}</Panel>
        <Panel title="Lessons finished" actions={<Link href="/portal/library">Lessons</Link>}><ul className="list">{d.progress.map((p: any) => <li key={p.id}><span>{p.name}</span><span className="row">{p.total ? <><progress value={p.done} max={p.total} aria-label={`${p.name} progress`} />{p.done} of {p.total}</> : <span className="soft">No lessons yet</span>}</span></li>)}</ul></Panel>
        <Panel title="Your results over time">{d.results.length ? <Bars label="Results over time" items={d.results.slice(-8).map((r: any) => [`${r.assessment.title}, ${fmtDate(r.submittedAt)}`, r.percentage])} format={(n) => `${n}%`} /> : <p className="empty">Your results appear here after your first test.</p>}</Panel>
        <Panel title="Fees" actions={<Link href="/portal/fees">My fees</Link>}><p className="big-number">{money(d.account.balance)}</p>{d.account.sessionsDue > 0 && <p>And {money(d.account.sessionsDue)} for personal sessions.</p>}<p>{d.account.next ? `Next: ${money(d.account.next.amount)} by ${fmtDate(d.account.next.dueOn)}.` : 'You have nothing to pay now.'}</p></Panel>
      </div>
    </>
  );
}

function TeacherHome({ d }: { d: any }) {
  return (
    <>
      <div className="cols">
        <Waiting items={[[d.sessionsWaiting, 'Personal sessions to admit', 'sessions'], [d.toGrade.reduce((n: number, g: any) => n + g.count, 0), 'Written answers to mark', 'assessments'], [d.unmarked.length, 'Classes without attendance', 'timetable'], [d.rejected.length, 'Materials to correct', 'materials']]} />
        <Panel title="Videos and materials" actions={<Link className="btn hot" href="/portal/materials">Open my chapters</Link>}><p>Add the video of each chapter first, then its notes and exercises. Students see them in the same order.</p></Panel>
        <Panel title="Next classes" actions={<Link href="/portal/timetable">Timetable</Link>}><Lessons items={d.lessons} /></Panel>
      </div>
      {d.rejected.length > 0 && <Panel title="Materials to correct"><ul className="list">{d.rejected.map((m: any) => <li key={m.id}><strong>{m.title}</strong><span>{m.reason}</span></li>)}</ul></Panel>}
      <Panel title="Lesson templates" actions={<Link href="/portal/help">User manual</Link>}><p>Prepare your slides, lesson plan, notes and tests with the LearnHub templates.</p><div className="row">{TEMPLATES.map(([file, name]) => <a key={file} className="btn quiet" href={`/templates/${file}`} download>{name}</a>)}</div></Panel>
      <Panel title="Your classes"><Table caption="Your classes" head={['Class', 'Subject', 'Students']} empty="The head teacher has not given you a class yet." rows={d.classes.map((c: any) => [c.class.name, c.subject.name, c.class._count.students])} /></Panel>
    </>
  );
}

function StaffHome({ d }: { d: any }) {
  return (
    <>
      <div className="cols">
        <Waiting items={[[d.applications?.SUBMITTED, 'Applications to check', 'applications'], [d.claimsWaiting, 'Payments to confirm', 'payments'], [d.adjustmentsWaiting, 'Corrections to decide', 'corrections'], [d.contentWaiting, 'Materials to review', 'materials'], [d.integrityWaiting, 'Exams to review', 'exam-reviews'], [d.reportsWaiting, 'Reports to sign', 'reports'], [d.sessionsWaiting, 'Personal sessions waiting for a teacher', 'sessions']]} />
        {d.students && <Panel title="Students" actions={<Link href="/portal/students">Students</Link>}><Facts items={Object.entries(d.students).map(([k, n]) => [word(k), String(n)])} />{d.schools !== null && <p>{d.schools} active schools</p>}{d.lessonsToday !== null && <p>{d.lessonsToday} classes today</p>}</Panel>}
        {d.byCombination && <Panel title="Active students by course"><Bars label="Active students by course" items={d.byCombination.map((c: any) => [c.code, c.count])} /></Panel>}
        {d.marks && <Panel title="Average result by subject">{d.marks.length ? <Table caption="Average result by subject" head={['Subject', 'Average', 'Passed']} empty="" rows={d.marks.map((m: any) => [m.subject, `${m.average}%`, `${m.passed} of ${m.total}`])} /> : <p className="empty">No test is marked yet.</p>}</Panel>}
        {d.staff && <Panel title="Accounts" actions={<Link href="/portal/staff">Staff accounts</Link>}><Facts items={Object.entries(d.staff).map(([k, n]) => [word(k), String(n)])} /></Panel>}
      </div>
      {d.absences && <Panel title="Often absent in the last 30 days"><Table caption="Often absent" head={['Student', 'Number', 'Absences']} empty="No student has missed enough classes to worry about." rows={d.absences.map((a: any) => [a.name, a.number, a.count])} /></Panel>}
    </>
  );
}

// ── Pages everyone has ──

export function Messages() {
  const q = useGet('/notifications');
  return (
    <Page title="Messages" actions={<button className="btn quiet" onClick={async () => { await api('POST', '/notifications/read', {}); await q.reload(); }}>Mark all as read</button>}>
      <Load q={q}>{(d) => d.items.length ? <Panel><ul className="list">{d.items.map((m: any) => <li key={m.id}><div className="max-w-prose"><strong>{m.title}</strong> {!m.readAt && <Tag is="PENDING">New</Tag>}<p className="whitespace-pre-wrap">{m.body.replace(/^Dear [^\n]*\n\n/, '')}</p></div><span className="soft">{fmtDateTime(m.createdAt)}</span></li>)}</ul></Panel> : <p className="empty">You have no messages yet.</p>}</Load>
    </Page>
  );
}

export function Account() {
  const { me } = useMe();
  const s = useGet<any[]>('/auth/sessions');
  return (
    <Page title="My account">
      <Panel title="Your details"><Facts items={[['Name', me.fullName], ['Email', me.email], ['Phone', me.phone], ['Role', word(me.role)], ['School', me.school?.name ?? (me.role === 'STUDENT' ? 'See your application' : 'All schools')], ['Sign-in code', me.mfaEnabled ? 'On' : 'Off']]} /></Panel>
      <PhotoPanel />
      <Panel title="Change password"><Form button="Change password" done="Password changed" run={(v) => api('POST', '/auth/password', v)} fields={[{ name: 'current', label: 'Current password', type: 'password', auto: 'current-password' }, { name: 'password', label: 'New password', type: 'password', auto: 'new-password', hint: 'At least 10 characters, with a number or symbol.' }]} /></Panel>
      <Panel title="Where you are signed in"><Load q={s}>{(rows) => <Table caption="Sessions" head={['Device', 'Address', 'Last used', '']} empty="" rows={rows.map((x) => [x.userAgent?.slice(0, 70) ?? 'Unknown device', x.ip, fmtDateTime(x.lastSeenAt), <Act key="o" label="Sign out here" run={async () => { await api('DELETE', `/auth/sessions/${x.id}`); await s.reload(); }} />])} />}</Load></Panel>
    </Page>
  );
}
