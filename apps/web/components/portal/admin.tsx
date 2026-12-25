'use client';
import { useState } from 'react';
import { api, fmtDate, fmtDateTime, money, useGet, word } from '@/lib/api';
import { Act, Facts, type Field, Form, Load, notify, Page, Panel, Pop, Table, Tabs, Tag } from '../ui';
import { type Learner, LEARNERS } from '@/lib/prices';
import { useMe } from './shell';

const STAFF = ['HEAD_OF_SCHOOL', 'ACCOUNTANT', 'STUDENT_AFFAIRS', 'TEACHER'];

export function Schools() {
  const q = useGet<any[]>('/admin/schools');
  return (
    <Page title="Schools" actions={<Pop label="Add a school">{(close) => <Form button="Add school" fields={[{ name: 'name', label: 'Name' }, { name: 'code', label: 'Short code', hint: 'Capital letters, for example KGL1.' }, { name: 'kind', label: 'Type', type: 'select', options: [['OWN', 'LearnHub school'], ['PARTNER', 'Partner school']], hint: 'The type decides the fees.' }, { name: 'district', label: 'District', required: false }, { name: 'phone', label: 'Phone', type: 'tel', required: false }, { name: 'email', label: 'Email', type: 'email', required: false }]} run={async (v) => { await api('POST', '/admin/schools', v); await q.reload(); close(); }} />}</Pop>}>
      <Panel><Load q={q}>{(rows) => <Table caption="Schools" head={['Name', 'Code', 'Type', 'District', 'Students', 'Staff', 'Status', '']} empty="Add your first school." rows={rows.map((s) => [s.name, s.code, word(s.kind), s.district, s._count.students, s._count.users, <Tag key="t" is={s.active ? 'ACTIVE' : undefined}>{s.active ? 'Open' : 'Closed'}</Tag>,
        <Act key="a" label={s.active ? 'Close to new students' : 'Open again'} confirm={s.active ? `${s.name} no longer appears on the application form. Its students keep their access.` : `${s.name} appears on the application form again.`} run={async () => { await api('PATCH', `/admin/schools/${s.id}`, { active: !s.active }); await q.reload(); }} />])} />}</Load></Panel>
    </Page>
  );
}

export function Staff() {
  const { me } = useMe();
  const [role, setRole] = useState('');
  const q = useGet<any[]>(`/admin/users${role ? `?role=${role}` : ''}`);
  const schools = useGet<any[]>('/admin/schools');
  const schoolField: Field = { name: 'schoolId', label: 'School', type: 'select', required: false, options: (schools.data ?? []).map((s) => [s.id, s.name]), hint: 'Leave empty only for a Main Administrator, or an accountant of all schools.' };
  return (
    <Page title="Staff accounts" actions={<Pop label="Add a person">{(close) => <Form button="Send invitation" done="Invitation sent by email" fields={[{ name: 'fullName', label: 'Full name' }, { name: 'email', label: 'Email', type: 'email' }, { name: 'phone', label: 'Phone', type: 'tel', required: false }, { name: 'role', label: 'Role', type: 'select', options: ['MAIN_ADMIN', ...STAFF].map((r) => [r, word(r)]) }, schoolField]} run={async (v) => { await api('POST', '/admin/users', { ...v, schoolId: v.schoolId ?? null }); await q.reload(); close(); }} />}</Pop>}>
      <Tabs label="Role" value={role} onChange={setRole} items={[['', 'All staff'], ...STAFF.map((r) => [r, word(r)] as [string, string]), ['STUDENT', 'Students']]} />
      <Panel><Load q={q}>{(rows) => <Table caption="Accounts" head={['Name', 'Email', 'Role', 'School', 'Sign-in code', 'Last sign-in', 'Status', '']} empty="No account here." rows={rows.map((u) => [u.fullName, u.email, word(u.role), u.school?.name ?? (u.role === 'STUDENT' ? '' : 'All schools'), u.mfaEnabled ? 'On' : 'Off', u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : 'Never', <Tag key="t" is={u.status}>{u.status === 'PENDING_EMAIL' ? 'Invited' : undefined}</Tag>,
        u.id !== me.id && <div key="a" className="row">
          {STAFF.includes(u.role) && <Pop kind="quiet" label="Change" title={u.fullName}>{(close) => <Form button="Save" done="Saved. The person must sign in again." initial={{ role: u.role, schoolId: u.school?.id }} fields={[{ name: 'role', label: 'Role', type: 'select', options: STAFF.map((r) => [r, word(r)]) }, schoolField]} run={async (v) => { await api('PATCH', `/admin/users/${u.id}`, v); await q.reload(); close(); }} />}</Pop>}
          {u.status !== 'PENDING_EMAIL' && <Act label={u.status === 'ACTIVE' ? 'Block' : 'Allow'} confirm={u.status === 'ACTIVE' ? `${u.fullName} is signed out and cannot sign in.` : `${u.fullName} can sign in again.`} run={async () => { await api('PATCH', `/admin/users/${u.id}`, { status: u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' }); await q.reload(); }} />}
          <Pop kind="quiet" label="Email" title={`Email of ${u.fullName}`}>{(close) => <Form button="Save email" done="Saved. The person signs in with the new email." initial={{ email: u.email }} fields={[{ name: 'email', label: 'Email', type: 'email', hint: 'Use this when the person gets a new or professional address. They sign in with it from now on.' }]} run={async (v) => { await api('PATCH', `/admin/users/${u.id}`, v); await q.reload(); close(); }} />}</Pop>
          {u.mfaEnabled && <Act label="Reset sign-in code" confirm={`Do this only after you have spoken to ${u.fullName}. They set up a new code at the next sign-in.`} run={async () => { await api('PATCH', `/admin/users/${u.id}`, { resetMfa: true }); await q.reload(); }} />}
        </div>])} />}</Load></Panel>
    </Page>
  );
}

const COURSE_KINDS = ['A_LEVEL', 'TVET', 'O_LEVEL', 'PROFESSIONAL', 'PRIMARY'];
/** Every subject has a code, so its name or code finds it in a long list. */
const matches = (s: any, find: string) => `${s.code} ${s.name}`.toLowerCase().includes(find.trim().toLowerCase());

export function Catalogue() {
  const { me } = useMe();
  const [find, setFind] = useState('');
  const q = useGet('/catalogue');
  return (
    <Page title="Courses and calendar">
      <Load q={q}>{({ subjects, combinations, years }) => (
        <>
          {me.permissions.includes('settings.manage') && <Panel title="School years" actions={<Pop label="Add a school year">{(close) => <Form button="Add year" fields={[{ name: 'name', label: 'Name', hint: 'For example 2027' }, { name: 'current', label: 'Make this the current year', type: 'checkbox' }, ...[1, 2, 3].flatMap((n): Field[] => [{ name: `s${n}`, label: `Term ${n} starts`, type: 'date', required: n === 1 }, { name: `e${n}`, label: `Term ${n} ends`, type: 'date', required: n === 1 }])]} run={async (v) => { await api('POST', '/catalogue/years', { name: v.name, current: v.current, terms: [1, 2, 3].flatMap((n) => (v[`s${n}`] && v[`e${n}`] ? [{ startsOn: v[`s${n}`], endsOn: v[`e${n}`] }] : [])) }); await q.reload(); close(); }} />}</Pop>}>
            <Table caption="Terms" head={['Year', 'Term', 'Starts', 'Ends']} empty="Add the school year before you approve students." rows={years.flatMap((y: any) => y.terms.map((t: any) => [`${y.name}${y.current ? ' (current)' : ''}`, t.number, fmtDate(t.startsOn), fmtDate(t.endsOn)]))} /></Panel>}
          <Panel title="Courses" actions={<Pop label="Add a course">{(close) => <CourseForm subjects={subjects} button="Add course" run={async (v) => { await api('POST', '/catalogue/combinations', v); await q.reload(); close(); }} />}</Pop>}>
            <Table caption="Courses" head={['Code', 'Name', 'Type', 'Length', 'Subjects', 'Applications', '']} empty="No course yet." rows={combinations.map((c: any) => [c.code, <div key="n">{c.name}{c.notice && <p className="soft">{c.notice}</p>}</div>, word(c.kind), c.months ? `${c.months} months` : 'Not set', c.subjects.map((s: any) => s.subject.name).join(', '), <Tag key="t" is={c.open ? 'ACTIVE' : undefined}>{c.open ? 'Open' : 'Closed'}</Tag>,
              <div key="a" className="row"><Act label={c.open ? `Close ${c.code}` : `Open ${c.code}`} run={async () => { await api('PATCH', `/catalogue/combinations/${c.id}`, { open: !c.open }); await q.reload(); }} /><Pop kind="quiet" label="Change" title={`Change ${c.code}`}>{(close) => <Form button="Save course" initial={{ name: c.name, months: c.months, notice: c.notice }} fields={[{ name: 'name', label: 'Name' }, { name: 'months', label: 'Length in months', type: 'number', min: 1, max: 60, required: false }, { name: 'notice', label: 'Applicants must read and accept this', type: 'textarea', required: false }]} run={async (v) => { await api('PATCH', `/catalogue/combinations/${c.id}`, { name: v.name, months: v.months ?? null, notice: v.notice ?? null }); await q.reload(); close(); }} />}</Pop></div>])} /></Panel>
          <Panel title="Subjects and chapters" actions={<Pop label="Add a subject">{(close) => <Form button="Add subject" fields={[{ name: 'code', label: 'Code', hint: 'For example MATH001' }, { name: 'name', label: 'Name' }]} run={async (v) => { await api('POST', '/catalogue/subjects', v); await q.reload(); close(); }} />}</Pop>}>
            <label className="field max-w-md">Find a subject<input type="search" value={find} onChange={(e) => setFind(e.target.value)} /></label>
            {subjects.filter((s: any) => matches(s, find)).map((s: any) => <details key={s.id}><summary className="py-1">{s.code}: {s.name} ({s.chapters.length} chapters)</summary><div className="stack py-3"><ol className="list">{s.chapters.map((c: any) => <li key={c.id}>{c.number}. {c.title}</li>)}</ol><Form button="Add chapter" done="Chapter added" initial={{ number: (s.chapters.at(-1)?.number ?? 0) + 1 }} fields={[{ name: 'number', label: 'Number', type: 'number', min: 1 }, { name: 'title', label: 'Title' }]} run={async (v) => { await api('POST', `/catalogue/subjects/${s.id}/chapters`, v); await q.reload(); }} /></div></details>)}</Panel>
        </>
      )}</Load>
    </Page>
  );
}
function CourseForm({ subjects, button, run }: { subjects: any[]; button: string; run: (v: any) => Promise<void> }) {
  const [ids, setIds] = useState<string[]>([]);
  const [find, setFind] = useState('');
  return <Form button={button} initial={{ kind: 'PROFESSIONAL' }} fields={[{ name: 'code', label: 'Code' }, { name: 'name', label: 'Name' }, { name: 'kind', label: 'Type', type: 'select', options: COURSE_KINDS.map((k) => [k, word(k)]) }, { name: 'months', label: 'Length in months', type: 'number', min: 1, max: 60, required: false }, { name: 'nesaCode', label: 'NESA code', required: false }, { name: 'notice', label: 'Notice for applicants', type: 'textarea', required: false }]} run={(v) => run({ ...v, months: v.months ?? null, nesaCode: v.nesaCode ?? null, notice: v.notice ?? null, subjectIds: ids })}>
    <fieldset className="wide"><legend className="font-semibold">Subjects</legend><label className="field mb-3 max-w-md">Find a subject<input type="search" value={find} onChange={(e) => setFind(e.target.value)} /></label><div className="row">{subjects.filter((s) => ids.includes(s.id) || matches(s, find)).map((s) => <label key={s.id} className="row"><input type="checkbox" checked={ids.includes(s.id)} onChange={(e) => setIds(e.target.checked ? [...ids, s.id] : ids.filter((x) => x !== s.id))} />{s.name}</label>)}</div></fieldset>
  </Form>;
}

const ITEMS: [code: string, label: string][] = [['COURSE', 'Course fee'], ['REGISTRATION', 'Registration fee'], ['TERM', 'School fees'], ['MATERIALS', 'Materials'], ['EXAM', 'Examination'], ['CERTIFICATE', 'Certificate']];

export function Prices() {
  const q = useGet<any[]>('/finance/fees');
  const cat = useGet('/catalogue');
  const year = cat.data?.years.find((y: any) => y.current);
  const save = async (f: any, close: () => void) => { await api('PUT', '/finance/fees', f); await q.reload(); close(); };
  const change = (f: any, name: string) => <Pop key="c" kind="quiet" label="Change" title={`${f.label}, ${name}`}>{(close) => <Form button="Save price" done="Price saved" initial={{ amount: f.amount, label: f.label }} fields={[{ name: 'label', label: 'Name' }, { name: 'amount', label: 'Amount in RWF', type: 'number', min: 1 }]} run={(v) => save({ yearId: f.yearId, schoolKind: f.schoolKind, learnerType: f.learnerType, combinationId: f.combinationId, code: f.code, frequency: f.frequency, ...v }, close)} />}</Pop>;
  const who = (f: any) => (f.schoolKind === 'PARTNER' ? 'Students of partner schools' : `${LEARNERS.find(([k]) => k === f.learnerType)?.[1]}s`);
  const courses = (cat.data?.combinations ?? []).filter((c: any) => c.open);
  const without = courses.filter((c: any) => c.kind === 'PROFESSIONAL' && !q.data?.some((f) => f.combinationId === c.id));
  return (
    <Page title="Fees and billing" intro="A new price applies to fees charged from now on. Amounts already charged do not change.">
      <Load q={q}>{(rows) => (
        <>
          <Panel title={`Usual fees ${year ? year.name : ''}`}><Table caption="Usual fees" head={['For', 'Fee', 'Amount', 'Charged', '']} empty="No fee set." rows={rows.filter((f) => !f.combinationId).map((f) => [who(f), f.label, money(f.amount), word(f.frequency), change(f, who(f))])} /></Panel>
          <Panel title="Prices of single courses" actions={year && <Pop label="Add a course price">{(close) => <Form button="Save price" done="Price saved" initial={{ code: 'COURSE', frequency: 'ONCE' }} fields={[
            { name: 'combinationId', label: 'Course', type: 'select', wide: true, options: courses.toSorted((a: any, b: any) => (a.kind === 'PROFESSIONAL' ? 0 : 1) - (b.kind === 'PROFESSIONAL' ? 0 : 1) || a.code.localeCompare(b.code)).map((c: any) => [c.id, `${c.code}: ${c.name}`]) },
            { name: 'code', label: 'What it is for', type: 'select', options: ITEMS }, { name: 'amount', label: 'Amount in RWF', type: 'number', min: 1 }, { name: 'frequency', label: 'Charged', type: 'select', options: [['ONCE', 'Once'], ['PER_TERM', 'Every term']] },
          ]} run={(v) => save({ ...v, yearId: year.id, schoolKind: 'OWN', learnerType: null, label: ITEMS.find(([k]) => k === v.code)![1] }, close)} />}</Pop>}>
            <p className="soft max-w-prose">A professional course needs its own price, because its materials, exams and certificates differ. For another course, a price here comes in place of the usual one with the same name.</p>
            {without.length > 0 && <p className="note wait">No price yet: {without.map((c: any) => c.name).join(', ')}. You can approve students of these courses after you add a price.</p>}
            <Table caption="Prices of single courses" head={['Course', 'Fee', 'Amount', 'Charged', '']} empty="No course has its own price yet." rows={rows.filter((f) => f.combination).map((f) => [f.combination.name, f.label, money(f.amount), word(f.frequency), <div key="a" className="row">{change(f, f.combination.name)}<Act label="Remove" confirm={`New students of ${f.combination.name} no longer pay: ${f.label}.`} run={async () => { await api('DELETE', `/finance/fees/${f.id}`); await q.reload(); }} /></div>])} />
          </Panel>
        </>
      )}</Load>
      <Panel title="Charge a new term"><p className="max-w-prose">Every active student is charged the fee of the term. Students already charged for that term are skipped.</p><ul className="list">{(year?.terms ?? []).map((t: any) => <li key={t.id}><span>Term {t.number}: {fmtDate(t.startsOn)} to {fmtDate(t.endsOn)}</span><Act label={`Charge term ${t.number}`} confirm="This adds fees to the account of every active student in all schools." run={async () => { const r = await api('POST', `/finance/terms/${t.id}/bill`, {}); notify([`${r.billed} students charged`, ...r.problems].join('. '), r.problems.length > 0); }} /></li>)}</ul></Panel>
    </Page>
  );
}

// ── Settings ──

type Spec = { key: string; label: string; hint?: string; type?: 'number' | 'text' | 'bool' | 'email' | 'url' | [string, string][]; empty?: boolean; list?: boolean };
const GROUPS: [string, Spec[]][] = [
  ['LearnHub', [{ key: 'institution.name', label: 'Name' }, { key: 'institution.email', label: 'Email for all enquiries', type: 'email' }, { key: 'institution.phones', label: 'Phones, separated by commas', list: true }, { key: 'institution.address', label: 'Address' }]],
  ['Applications', [{ key: 'admission.registration_pattern', label: 'Registration number', hint: '{YYYY} is the year and {SEQ:4} is a 4-digit counter.' }, { key: 'admission.min_years_o_level', label: 'Years needed since O-Level', type: 'number' }, { key: 'admission.min_years_a_level', label: 'Years needed since A-Level', type: 'number' }, { key: 'admission.max_file_mb', label: 'Largest document, MB', type: 'number' }]],
  ['Teaching', [{ key: 'video.min_minutes', label: 'Shortest video, minutes', type: 'number' }, { key: 'video.max_minutes', label: 'Longest video, minutes', type: 'number' }, { key: 'video.first_choice', label: 'Where new videos usually go', type: [['YOUTUBE', 'YouTube'], ['UPLOAD', 'LearnHub’s own storage']], hint: 'Teachers can choose either way for each lesson.' }, { key: 'video.max_quality', label: 'Best quality of an uploaded video', type: [['360', '360p, least storage'], ['480', '480p'], ['720', '720p, most storage']] }, { key: 'video.keep_original', label: 'Keep the original file after an upload is prepared', type: 'bool' }, { key: 'assessment.pass_mark', label: 'Usual pass mark, %', type: 'number' }, { key: 'assessment.extra_attempts', label: 'Usual number of extra attempts', type: 'number' }, { key: 'integrity.warning_limit', label: 'Camera warnings before a review', type: 'number' }, { key: 'meetings.server', label: 'Video server for live classes', type: 'url', empty: true, hint: 'The https address of a Jitsi server. Live classes are off while this is empty.' }]],
  ['Attendance and reminders', [{ key: 'attendance.alert_absences', label: 'Absences in 30 days before an alert', type: 'number' }, { key: 'reminders.lesson_minutes', label: 'Remind before a class, minutes', type: 'number' }]],
  ['Reports', [{ key: 'reports.attempt', label: 'Result used when a test was repeated', type: [['BEST', 'Best'], ['LATEST', 'Latest']] }, { key: 'reports.show_position', label: 'Show position in class', type: 'bool' }]],
];

export function SettingsPage() {
  const q = useGet('/admin/settings');
  const templates = useGet<any[]>('/notifications/templates');
  const put = async (key: string, value: unknown) => { await api('PUT', `/admin/settings/${key}`, { value }); };
  return (
    <Page title="Settings" intro="Every change is recorded in the change history.">
      <Load q={q}>{({ values: v, grantable, defaults }) => (
        <>
          {GROUPS.map(([title, specs]) => (
            <Panel key={title} title={title}><Form button="Save changes" initial={Object.fromEntries(specs.map((s) => [s.key, s.list ? v[s.key].join(', ') : v[s.key]]))}
              fields={specs.map((s) => ({ name: s.key, label: s.label, hint: s.hint, required: !s.empty && s.type !== 'bool', type: Array.isArray(s.type) ? 'select' : s.type === 'bool' ? 'checkbox' : s.type === 'url' ? 'text' : (s.type ?? 'text'), ...(Array.isArray(s.type) ? { options: s.type } : {}), step: 'any' }))}
              run={async (x) => { for (const s of specs) { const value = s.list ? String(x[s.key]).split(',').map((p) => p.trim()).filter(Boolean) : typeof v[s.key] === 'number' && x[s.key] !== undefined ? Number(x[s.key]) : (x[s.key] ?? null); if (JSON.stringify(value) !== JSON.stringify(v[s.key])) await put(s.key, value); } await q.reload(); notify('Saved'); }} /></Panel>
          ))}
          <Panel title="Papers each student must send"><p className="soft">Everything else is optional. A private candidate who finished A-Level always sends the A-Level results as well.</p><Papers value={v['admission.documents']} save={async (x) => { await put('admission.documents', x); await q.reload(); }} /></Panel>
          <Panel title="Personal sessions"><Form button="Save sessions" initial={{ ...v['sessions.prices'], hours: v['sessions.block_hours'], notice: v['sessions.notice_hours'], first: v['sessions.pay_first'] }} fields={[
            ...LEARNERS.map(([k, name]): Field => ({ name: k, label: `Price for a ${name.toLowerCase()}, RWF`, type: 'number', min: 1 })), { name: 'hours', label: 'Hours for this price', type: 'number', min: 1, max: 8 }, { name: 'notice', label: 'Students book at least this many hours before', type: 'number', min: 0, max: 168 }, { name: 'first', label: 'The session opens only after its payment is confirmed', type: 'checkbox', wide: true },
          ]} run={async ({ hours, notice, first, ...prices }) => { await put('sessions.prices', prices); await put('sessions.block_hours', hours); await put('sessions.notice_hours', notice); await put('sessions.pay_first', first); await q.reload(); notify('Saved'); }} /></Panel>
          <Panel title="Where students pay"><Form button="Save payment details" done="Saved" initial={v['payment.ekash']} fields={[{ name: 'bank', label: 'Bank' }, { name: 'account', label: 'Account number', hint: 'Check every digit. Students send money to this account.' }, { name: 'payee', label: 'Name students see when paying' }, { name: 'code', label: 'What students press', hint: 'For example *182*1*2#' }]} run={async (x) => { await put('payment.ekash', x); await q.reload(); }} /></Panel>
          <Panel title="Payment plan"><p className="soft">Each part is the share of the term’s fees that must be paid in total by that date. A change applies to fees charged from now on.</p>
            <Form className="four" button="Save payment plan" initial={Object.fromEntries(v['payment.plan'].flatMap((p: any, i: number) => [[`l${i}`, p.label], [`p${i}`, p.cumulativePercent], [`k${i}`, p.daysAfterBilling !== null ? 'days' : 'term'], [`n${i}`, p.daysAfterBilling ?? p.termPercent]]))}
              fields={[0, 1, 2, 3].flatMap((i): Field[] => { const required = i < 1; return [{ name: `l${i}`, label: `Part ${i + 1}: name`, required }, { name: `p${i}`, label: 'Total paid, %', type: 'number', min: 1, max: 100, required }, { name: `k${i}`, label: 'Due', type: 'select', options: [['days', 'Days after charging'], ['term', '% of the term gone']], required }, { name: `n${i}`, label: 'Days or %', type: 'number', min: 0, required }]; })}
              run={async (x) => { await put('payment.plan', [0, 1, 2, 3].filter((i) => x[`l${i}`]).map((i) => ({ label: x[`l${i}`], cumulativePercent: x[`p${i}`], daysAfterBilling: x[`k${i}`] === 'days' ? x[`n${i}`] : null, termPercent: x[`k${i}`] === 'term' ? x[`n${i}`] : null }))); await q.reload(); notify('Saved'); }} /></Panel>
          <Panel title="Grades on reports">{!v['reports.grades'] && <p className="note wait">No grading scale is set, so reports show no letter grades.</p>}<Form button="Save grades" initial={{ text: v['reports.grades']?.map((g: any) => `${g.grade} ${g.from}`).join('\n') }} fields={[{ name: 'text', label: 'One grade on each line, with its lowest percentage', type: 'textarea', required: false, hint: 'For example: A 80. Leave empty to show no grades.' }]}
            run={async (x) => { const list = String(x.text ?? '').split('\n').filter((l) => l.trim()).map((l) => { const m = /^\s*(.+?)\s+(\d+(?:\.\d+)?)\s*$/.exec(l); if (!m) throw new Error(`"${l}" needs a grade and a number, for example A 80`); return { grade: m[1], from: Number(m[2]) }; }); await put('reports.grades', list.length ? list : null); await q.reload(); notify('Saved'); }} /></Panel>
          <Panel title="How much each test counts">{!v['reports.weights'] && <p className="note wait">This is not set, so end-of-term reports show marks without subject totals.</p>}<Form button="Save weights" initial={v['reports.weights'] ?? {}} fields={['QUIZ', 'CHAPTER_TEST', 'ASSIGNMENT', 'MIDTERM', 'END_OF_TERM'].map((k) => ({ name: k, label: `${word(k)}, %`, type: 'number', min: 0, max: 100, required: false }))} run={async (x) => { await put('reports.weights', Object.keys(x).length ? Object.fromEntries(['QUIZ', 'CHAPTER_TEST', 'ASSIGNMENT', 'MIDTERM', 'END_OF_TERM'].map((k) => [k, x[k] ?? 0])) : null); await q.reload(); notify('Saved'); }} /></Panel>
          <Panel title="What each role may do"><p className="soft">The Main Administrator alone manages accounts, fees, corrections, settings and the change history. Those cannot be given away.</p><Roles grantable={grantable} defaults={defaults} value={v['roles.permissions']} save={async (x) => { await put('roles.permissions', x); await q.reload(); }} /></Panel>
          <Panel title="Messages sent to people"><Load q={templates}>{(rows) => rows.map((t) => <details key={t.key}><summary className="py-1">{t.subject}{t.changed ? ' (changed)' : ''}</summary><div className="py-3"><Form button="Save message" done="Saved" initial={t} fields={[{ name: 'subject', label: 'Subject', wide: true }, { name: 'body', label: 'Message', type: 'textarea', hint: 'Keep the words inside { }. LearnHub fills them in.' }]} run={async (x) => { await api('PUT', `/notifications/templates/${t.key}`, x); await templates.reload(); }} /></div></details>)}</Load></Panel>
        </>
      )}</Load>
    </Page>
  );
}
const PAPERS = ['PASSPORT_PHOTO', 'NATIONAL_ID', 'O_LEVEL_RESULT', 'A_LEVEL_RESULT'];
function Papers({ value, save }: { value: Record<Learner, string[]>; save: (v: Record<Learner, string[]>) => Promise<void> }) {
  const [on, setOn] = useState(value);
  return <><Table caption="Papers" head={['Paper', ...LEARNERS.map(([, name]) => name)]} empty="" rows={PAPERS.map((p) => [word(p), ...LEARNERS.map(([k, name]) => <input key={k} type="checkbox" aria-label={`${name}: ${word(p)}`} checked={on[k].includes(p)} onChange={(e) => setOn({ ...on, [k]: e.target.checked ? [...on[k], p] : on[k].filter((x) => x !== p) })} />)])} /><Act kind="" label="Save papers" run={() => save(on)} done="Saved" /></>;
}
const MAY: Record<string, string> = { 'catalogue.manage': 'Edit courses', 'calendar.manage': 'Edit the calendar', 'classes.manage': 'Manage classes', 'teachers.view': 'See teachers', 'applications.review': 'Decide applications', 'students.view': 'See students', 'students.manage': 'Change students', 'students.records': 'Download student papers', 'certificates.manage': 'Issue certificates', 'documents.view': 'Read office documents', 'finance.view': 'See accounts', 'finance.verify': 'Confirm payments', 'finance.record': 'Record payments', 'finance.request_adjustment': 'Ask for corrections', 'finance.totals': 'See money totals', 'content.create': 'Create lessons', 'content.approve': 'Approve lessons', 'assessments.create': 'Create tests', 'integrity.review': 'Review exams', 'attendance.record': 'Record attendance', 'attendance.view': 'See attendance', 'timetable.manage': 'Edit the timetable', 'sessions.view': 'See personal sessions', 'sessions.manage': 'Cancel personal sessions', 'marks.view': 'See marks', 'reports.prepare': 'Prepare reports', 'reports.approve': 'Sign reports (head teacher only)' };
function Roles({ grantable, defaults, value, save }: { grantable: string[]; defaults: Record<string, string[]>; value: Record<string, string[]>; save: (v: Record<string, string[]>) => Promise<void> }) {
  const [on, setOn] = useState<Record<string, string[]>>(() => Object.fromEntries(STAFF.map((r) => [r, value[r] ?? defaults[r] ?? []])));
  return <><Table caption="Permissions" head={['May', ...STAFF.map(word)]} empty="" rows={grantable.filter((p) => p !== 'learn').map((p) => [MAY[p] ?? p, ...STAFF.map((r) => <input key={r} type="checkbox" aria-label={`${word(r)}: ${MAY[p] ?? p}`} checked={on[r]!.includes(p)} onChange={(e) => setOn({ ...on, [r]: e.target.checked ? [...on[r]!, p] : on[r]!.filter((x) => x !== p) })} />)])} /><Act kind="" label="Save permissions" confirm="The change applies the next time each person opens a page." run={() => save(on)} done="Saved" /></>;
}

export function History() {
  const [before, setBefore] = useState<string[]>([]);
  const [action, setAction] = useState('');
  const q = useGet<any[]>(`/admin/audit?action=${action}${before.length ? `&before=${before.at(-1)}` : ''}`);
  return (
    <Page title="Change history" intro="Nobody can edit or delete these lines, not even the Main Administrator.">
      <Tabs label="Show" value={action} onChange={(v) => { setAction(v); setBefore([]); }} items={[['', 'Everything'], ['payment', 'Payments'], ['adjustment', 'Corrections'], ['user', 'Accounts'], ['setting', 'Settings'], ['application', 'Applications'], ['content', 'Lessons'], ['result', 'Corrected marks'], ['auth', 'Sign-in']]} />
      <Panel><Load q={q}>{(rows) => <><Table caption="Change history" head={['When', 'Who', 'What', 'Details', 'Address']} empty="Nothing recorded." rows={rows.map((r) => [fmtDateTime(r.at), r.actor ? `${r.actor.fullName}, ${word(r.actor.role)}` : 'System', r.action.replace(/[._]/g, ' '), <code key="d" className="line-clamp-3 max-w-md text-sm break-all">{r.detail && Object.keys(r.detail).length ? JSON.stringify(r.detail) : ''}</code>, r.ip])} /><div className="row">{before.length > 0 && <button className="btn quiet" onClick={() => setBefore(before.slice(0, -1))}>Newer</button>}{rows.length === 100 && <button className="btn quiet" onClick={() => setBefore([...before, rows.at(-1).id])}>Older</button>}</div></>}</Load></Panel>
    </Page>
  );
}

// ── System and tests ──

/** Shown only while invented students are in the database. */
function DemoStudents() {
  const { me } = useMe();
  const q = useGet<{ students: number }>(me.permissions.includes('settings.manage') ? '/admin/demo' : null);
  if (!q.data?.students) return null;
  return (
    <Panel title="Demo students">
      <p className="max-w-prose">{q.data.students} invented students are here for trying LearnHub. Their accounts end with @demo.learnhub.test. Removing them also removes their applications, papers, payments, tests, attendance and personal sessions. Real students, staff and lessons stay, and the change history records the removal.</p>
      <Act kind="danger" label="Remove demo students" ask="Type REMOVE DEMO STUDENTS to confirm" run={async (confirm) => { const r = await api('POST', '/admin/demo/remove', { confirm }); notify(`Removed ${r.students} demo students and ${r.records} of their records`); await q.reload(); }} />
    </Panel>
  );
}

export function System() {
  const q = useGet('/system/status');
  const sent = useGet<any[]>('/notifications/deliveries');
  return (
    <Page title="System and tests" actions={<button className="btn quiet" onClick={() => void q.reload()}>Check again</button>}>
      <DemoStudents />
      <Load q={q}>{(d) => (
        <>
          <Panel title="Running now"><Facts items={[['Version', d.version], ['Environment', word(d.environment.toUpperCase())], ['Running since', fmtDateTime(d.startedAt)], ['Memory', `${d.memoryMb} MB`], ['Database', `PostgreSQL ${d.database.version}, answered in ${d.database.responseMs} ms`], ['Database changes applied', d.database.migrations], ['File storage', `${d.storage.driver === 'local' ? 'This computer' : 'S3 storage'}, ${d.storage.ok ? 'working' : 'not writable'}`], ['Email', d.email.sendsRealEmail ? 'Sends real email' : 'Test mode: kept here, not sent'], ['Emails', Object.entries(d.email.queue).map(([k, n]) => `${word(k)} ${n}`).join(', ') || 'None'], ['Videos', Object.entries(d.video).filter(([k]) => k !== 'NONE').map(([k, n]) => `${word(k)} ${n}`).join(', ') || 'None']]} /></Panel>
          <Panel title="Background jobs"><Table caption="Jobs" head={['Job', 'Last run', 'Result']} empty="Jobs are turned off on this server." rows={Object.entries(d.jobs as Record<string, any>).map(([name, j]) => [word(name.toUpperCase()), j?.at ? fmtDateTime(j.at) : 'Not yet', <Tag key="t" is={j?.error ? 'FAILED' : j?.at ? 'COMPLETED' : undefined}>{j?.error ?? (j?.at ? 'Finished' : 'Waiting')}</Tag>])} /></Panel>
          <Panel title="Tests"><p className="soft">These come from files written by the last test runs, with the date of each run.</p>
            {d.tests.length === 0 ? <p className="empty">No test run is recorded on this server.</p> : d.tests.map((t: any) => <details key={t.area}><summary className="py-2"><strong>{t.area}</strong> <Tag is={t.failed ? 'FAILED' : 'COMPLETED'}>{t.failed ? `${t.failed} failed, ${t.passed} passed` : `${t.passed} passed`}</Tag> <span className="soft">{fmtDateTime(t.ranAt)}</span></summary>
              {t.figures && <Facts items={t.figures} />}{t.note && <p className="note">{t.note}</p>}<ul className="list">{t.cases.map((c: any, i: number) => <li key={i}><span>{c.name}</span><Tag is={c.ok ? 'COMPLETED' : 'FAILED'}>{c.ok ? 'Passed' : 'Failed'}</Tag></li>)}</ul></details>)}</Panel>
        </>
      )}</Load>
      <Panel title="Last messages"><Load q={sent}>{(rows) => <Table caption="Messages" head={['When', 'To', 'Subject', 'By', 'Status', 'Problem']} empty="No message yet." rows={rows.map((m) => [fmtDateTime(m.notification.createdAt), m.notification.user.email, m.notification.title, word(m.channel), <Tag key="t" is={m.status} />, m.lastError ?? m.error])} />}</Load></Panel>
    </Page>
  );
}
