'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, fmtDate, fmtDateTime, fmtTime, minutes, today, useGet, word } from '@/lib/api';
import { Act, Facts, Form, Load, notify, Page, Panel, Pop, Table, Tabs, Tag } from '../ui';
import { useMe } from './shell';

export function Search({ onSearch, label }: { onSearch: (q: string) => void; label: string }) {
  return <form className="row" role="search" onSubmit={(e) => { e.preventDefault(); onSearch(String(new FormData(e.currentTarget).get('q') ?? '')); }}><input name="q" type="search" aria-label={label} placeholder={label} className="!w-72" /><button className="btn quiet">Search</button></form>;
}

// ── Photo ──

export function PhotoPanel() {
  const { me, reload } = useMe();
  const [shown, setShown] = useState(0);
  const student = me.role === 'STUDENT';
  return (
    <Panel title="Your photo">
      <div className="person">
        {me.hasPhoto
          // eslint-disable-next-line @next/next/no-img-element
          ? <img className="photo" src={`/api/records/photo?v=${shown}`} alt={`Photo of ${me.fullName}`} />
          : <span className="photo" aria-hidden="true">{me.fullName.split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>}
        <div className="stack">
          <p className="max-w-prose">{student ? 'Add a clear photo of your face, like on an ID card. It is printed on your registration form and your school report.' : 'Add a clear photo of your face.'}</p>
          <div className="row">
            <label className="btn cursor-pointer">{me.hasPhoto ? 'Change photo' : 'Add photo'}<input type="file" className="sr-only" accept="image/png,image/jpeg" onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              const form = new FormData();
              form.append('file', file);
              try { await api('POST', '/records/photo', form); await reload(); setShown(Date.now()); notify('Photo saved'); } catch (err) { notify((err as Error).message, true); }
            }} /></label>
            {student && <a className="btn quiet" href="/api/records/registration-form">Download my registration form</a>}
          </div>
          <small className="soft">JPG or PNG, up to 5 MB.</small>
        </div>
      </div>
    </Panel>
  );
}

/** Every paper of one student, in one window. */
export function Papers({ s }: { s: any }) {
  const { me } = useMe();
  const may = (p: string) => me.permissions.includes(p);
  const [noPhoto, setNoPhoto] = useState(false);
  return (
    <div className="person">
      {noPhoto || !s.hasPhoto ? <span className="photo text-center !text-base" role="img" aria-label="No photo yet">No photo</span>
        // eslint-disable-next-line @next/next/no-img-element
        : <img className="photo" src={`/api/records/students/${s.id}/photo`} alt={`Photo of ${s.user.fullName}`} onError={() => setNoPhoto(true)} />}
      <ul className="list min-w-64 grow">
        <li><span>Registration form</span><a href={`/api/records/students/${s.id}/registration-form`}>Download PDF</a></li>
        {s.class && <li><span>School report with the marks so far</span><a href={`/api/reports/live/${s.id}/pdf`}>Download PDF</a></li>}
        <li><span>Weekly reports</span><Link href={`/portal/weekly/${s.id}`}>See the weeks</Link></li>
        {may('certificates.manage') && s.registrationNumber && <li><span>Certificate</span><Link href={`/portal/certificates/${s.id}`}>Prepare</Link></li>}
      </ul>
    </div>
  );
}

// ── Weekly report ──

export function Weekly({ id }: { id?: string }) {
  const who = id ? `?studentId=${id}` : '';
  const list = useGet<{ name: string; weeks: { week: string; to: string }[] }>(`/weekly-reports${who}`);
  const [chosen, setWeek] = useState('');
  const week = chosen || list.data?.weeks[0]?.week || '';
  const q = useGet(week ? `/weekly-reports/${week}${who}` : null);
  return (
    <Page title={id ? `Weekly report of ${list.data?.name ?? 'a student'}` : 'Weekly report'} intro="What happened from Monday to Sunday. The report of this week fills up day by day."
      actions={week && <a className="btn" href={`/api/weekly-reports/${week}/pdf${who}`}>Download PDF</a>}>
      <Load q={list}>{(d) => (
        <div className="field max-w-sm"><label htmlFor="week">Week</label><select id="week" value={week} onChange={(e) => setWeek(e.target.value)}>{d.weeks.map((w, i) => <option key={w.week} value={w.week}>{fmtDate(w.week)} to {fmtDate(w.to)}{i === 0 ? ' (this week)' : ''}</option>)}</select></div>
      )}</Load>
      {week && <Load q={q}>{(r) => (
        <>
          <dl className="stats">{r.facts.map((f: any) => <div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>
          <div className="cols">{r.tables.map((t: any) => <Panel key={t.title} title={t.title}><Table caption={t.title} head={t.columns} rows={t.rows} empty={t.empty} /></Panel>)}</div>
        </>
      )}</Load>}
    </Page>
  );
}

// ── Agreement ──

/** Lines that start with # are headings. */
const Text = ({ body }: { body: string }) => <>{body.split('\n').filter((l) => l.trim()).map((l, i) => (l.startsWith('# ') ? <h3 key={i}>{l.slice(2)}</h3> : <p key={i}>{l}</p>))}</>;

export function Agreement() {
  const { me, reload } = useMe();
  const q = useGet('/records/agreement');
  return (
    <Page title="Agreement" intro="Read it to the end. Choosing “I agree” is your signature." actions={q.data && <a className="btn quiet" href="/api/records/agreement/pdf">Download PDF</a>}>
      <Load q={q}>{(a) => !a ? <p className="empty">There is no agreement for your account yet.</p> : (
        <>
          <article className="paper"><h2>{a.title}</h2><Text body={a.body} /></article>
          {a.signature
            ? <div className="note good"><p>Signed by <strong>{a.signature.fullName}</strong> on {fmtDateTime(a.signature.signedAt)}.</p></div>
            : <Panel title="Sign"><Form button="I agree" done="Signed. You can download your copy." fields={[{ name: 'agree', label: `I, ${me.fullName}, have read this agreement and I agree to it.`, type: 'checkbox', required: true, wide: true }]}
              run={async () => { await api('POST', '/records/agreement/sign', { agreementId: a.id, agree: true }); await q.reload(); await reload(); }} /></Panel>}
        </>
      )}</Load>
    </Page>
  );
}

export function Agreements() {
  const { me } = useMe();
  const [audience, setAudience] = useState('STUDENT');
  const [text, setText] = useState('');
  const q = useGet(`/records/agreements?audience=${audience}&q=${encodeURIComponent(text)}`);
  const signed = q.data?.people.filter((p: any) => p.signedAt).length ?? 0;
  return (
    <Page title="Signed agreements" intro="Everyone signs the agreement of their role once. A new version must be signed again." actions={<Search label="Name" onSearch={setText} />}>
      <Tabs label="Agreement of" value={audience} onChange={setAudience} items={[['STUDENT', 'Students'], ['TEACHER', 'Teachers'], ['STAFF', 'Office staff']]} />
      <Load q={q}>{(d) => (
        <>
          <Panel title={d.agreement?.title ?? 'No agreement yet'} actions={<>{d.agreement && <Pop kind="quiet" label="Read it" title={d.agreement.title}>{() => <div className="stack"><Text body={d.agreement.body} /></div>}</Pop>}
            {me.permissions.includes('settings.manage') && <Pop kind="quiet" label="Write a new version">{(close) => (
              <Form button="Publish new version" done="Published. Everyone it concerns is asked to sign it." initial={{ title: d.agreement?.title, body: d.agreement?.body }} fields={[{ name: 'title', label: 'Title', wide: true }, { name: 'body', label: 'Text', type: 'textarea', hint: 'Start a line with # and a space to make it a heading.' }]}
                run={async (v) => { await api('POST', '/records/agreements', { ...v, audience }); await q.reload(); close(); }} />
            )}</Pop>}</>}>
            <p>{d.agreement ? `Version ${d.agreement.version}, since ${fmtDate(d.agreement.createdAt)}. ${signed} of ${d.people.length} people listed here have signed it.` : 'Write the first version.'}</p>
          </Panel>
          <Panel title="People"><Table caption="People" head={['Name', 'Role', 'Student ID', 'Signed', '']} empty="Nobody found." rows={d.people.map((p: any) => [p.fullName, word(p.role), p.student?.registrationNumber ?? '', p.signedAt ? fmtDateTime(p.signedAt) : <Tag key="t" is="PENDING">Not signed</Tag>, p.signedAt && <a key="d" href={`/api/records/agreements/${p.id}/pdf`}>Download PDF</a>])} /></Panel>
        </>
      )}</Load>
    </Page>
  );
}

// ── Documents ──

const SAMPLES: [string, string][] = [['registration-form', 'Student registration form'], ['school-report', 'School report'], ['certificate', 'Certificate'], ['weekly-report', 'Weekly report'], ['agreement', 'Student agreement']];
const DOC_KINDS: [string, string][] = [['POLICY', 'Policies'], ['PROCEDURE', 'Procedure manuals'], ['TEMPLATE', 'Templates'], ['CONTRACT', 'Contracts'], ['OTHER', 'Other papers']];
const size = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function Documents() {
  const { me } = useMe();
  const manage = me.permissions.includes('documents.manage');
  const q = useGet<any[]>('/documents');
  return (
    <Page title="Documents" intro={manage ? 'Policies, manuals and templates. Office staff see the ones meant for them. You can also share one with a single person.' : 'Policies, manuals and templates, and the papers shared with you.'} actions={manage && (
      <Pop label="Add a document">{(close) => (
        <Form button="Add document" done="Document added" initial={{ forStaff: true }} fields={[
          { name: 'title', label: 'Title' }, { name: 'kind', label: 'Type', type: 'select', options: DOC_KINDS }, { name: 'description', label: 'What it is for', type: 'textarea', required: false },
          { name: 'file', label: 'File', type: 'file', accept: '.pdf,.docx,.pptx,.xlsx,image/png,image/jpeg', hint: 'PDF, Word, PowerPoint, Excel or a picture, up to 25 MB.' }, { name: 'forStaff', label: 'All office staff may read it', type: 'checkbox', wide: true },
        ]} run={async (v) => { const f = new FormData(); for (const k of ['title', 'kind', 'description', 'forStaff']) if (v[k] !== undefined) f.append(k, String(v[k])); f.append('file', v.file); await api('POST', '/documents', f); await q.reload(); close(); }} />
      )}</Pop>)}>
      <Load q={q} empty={me.role === 'STUDENT' || me.role === 'TEACHER' ? 'Nothing is shared with you now.' : 'No document yet.'}>{(rows) => DOC_KINDS.map(([kind, title]) => {
        const list = rows.filter((d) => d.kind === kind);
        return list.length > 0 && <Panel key={kind} title={title}><ul className="list">{list.map((d) => <DocumentRow key={d.id} d={d} manage={manage} reload={q.reload} />)}</ul></Panel>;
      })}</Load>
      {(manage || me.permissions.includes('documents.view')) && <Panel title="Papers LearnHub fills in by itself"><p className="soft max-w-prose">These are made from the records of each student. Open a sample to see how the paper looks.</p><ul className="list">{SAMPLES.map(([k, l]) => <li key={k}><span>{l}</span><a href={`/api/documents/samples/${k}`}>Download sample</a></li>)}</ul></Panel>}
    </Page>
  );
}

function DocumentRow({ d, manage, reload }: { d: any; manage: boolean; reload: () => Promise<void> }) {
  const opens = ['application/pdf', 'image/png', 'image/jpeg'].includes(d.mime);
  return (
    <li>
      <div className="max-w-prose"><strong>{d.title}</strong>{d.description && <p>{d.description}</p>}<p className="soft">{size(d.size)}, added {fmtDate(d.createdAt)}{d.sharedWithMe ? ', shared with you' : ''}{manage ? `. ${d.archived ? 'In the archive' : d.forStaff ? 'All office staff may read it' : 'Only people you share it with may read it'}${d.shares.length ? `. Shared with ${d.shares.map((s: any) => s.user.fullName).join(', ')}` : ''}.` : '.'}</p></div>
      <div className="row">
        {opens && <a className="btn quiet" href={`/api/documents/${d.id}/file`} target="_blank" rel="noreferrer" aria-label={`Read ${d.title}`}>Read</a>}
        <a className="btn quiet" href={`/api/documents/${d.id}/file?download=1`} aria-label={`Download ${d.title}`}>Download</a>
        {manage && <>
          {!d.archived && <Pop kind="quiet" label="Share" title={`Share ${d.title}`}>{() => <Share d={d} reload={reload} />}</Pop>}
          <Act label={d.archived ? 'Put back' : 'Archive'} run={async () => { await api('PATCH', `/documents/${d.id}`, { archived: !d.archived }); await reload(); }} />
        </>}
      </div>
    </li>
  );
}

function Share({ d, reload }: { d: any; reload: () => Promise<void> }) {
  const [text, setText] = useState('');
  const q = useGet<any[]>(`/documents/people?q=${encodeURIComponent(text)}`);
  const has = new Set(d.shares.map((s: any) => s.user.id));
  return (
    <div className="stack">
      <p>The person gets a message and finds the document in their account. Students and teachers see only what you share with them here.</p>
      {d.shares.length > 0 && <><h3>Shared with</h3><ul className="list">{d.shares.map((s: any) => <li key={s.user.id}><span>{s.user.fullName}, {word(s.user.role)}</span><Act label={`Stop sharing with ${s.user.fullName}`} run={async () => { await api('POST', `/documents/${d.id}/unshare`, { userId: s.user.id }); await reload(); }} /></li>)}</ul></>}
      <Search label="Name, email or student ID" onSearch={setText} />
      <Load q={q} empty="Nobody found.">{(people) => <ul className="list">{people.filter((p) => !has.has(p.id)).map((p) => <li key={p.id}><span>{p.fullName}, {word(p.role)}{p.student?.registrationNumber ? `, ${p.student.registrationNumber}` : ''}</span><Act label={`Share with ${p.fullName}`} done="Shared" run={async () => { await api('POST', `/documents/${d.id}/share`, { userIds: [p.id] }); await reload(); }} /></li>)}</ul>}</Load>
    </div>
  );
}

// ── Certificates ──

export function Certificates() {
  const [text, setText] = useState('');
  const q = useGet<any[]>(`/certificates?q=${encodeURIComponent(text)}`);
  return (
    <Page title="Certificates" intro="To prepare one, open Students, choose Papers beside the name, then Certificate." actions={<Search label="Name or student ID" onSearch={setText} />}>
      <Panel><Load q={q}>{(rows) => <Table caption="Certificates" head={['Number', 'Student', 'Student ID', 'For', 'Issued', 'Status', '']} empty="No certificate is issued yet." rows={rows.map((c) => [
        c.number, c.student.user.fullName, c.student.registrationNumber, `${c.data.course}${c.kind === 'YEAR' ? `, ${c.data.period}` : ''}`, fmtDate(c.issuedAt), <Tag key="t" is={c.withdrawnAt ? 'REJECTED' : 'ACTIVE'}>{c.withdrawnAt ? 'Withdrawn' : 'Issued'}</Tag>,
        <div key="a" className="row"><a href={`/api/certificates/${c.id}/pdf?download=1`}>Download PDF</a>{!c.withdrawnAt && <Act kind="danger" label="Withdraw" ask="Why is it withdrawn?" confirm="The student no longer sees it. The record and its number stay." run={async (note) => { await api('POST', `/certificates/${c.id}/withdraw`, { note }); await q.reload(); }} />}</div>,
      ])} />}</Load></Panel>
    </Page>
  );
}

export function PrepareCertificate({ id }: { id: string }) {
  const q = useGet(`/certificates/students/${id}`);
  const [kind, setKind] = useState('YEAR');
  const [made, setMade] = useState<{ id: string; number: string } | null>(null);
  return (
    <Page title={q.data ? `Certificate for ${q.data.student.name}` : 'Certificate'} actions={<Link className="btn quiet" href="/portal/certificates">All certificates</Link>}>
      {made ? <><div className="note good"><p>Certificate {made.number} is ready. The student can see it now.</p><a className="btn" href={`/api/certificates/${made.id}/pdf?download=1`}>Download PDF</a></div><iframe className="viewer" src={`/api/certificates/${made.id}/pdf`} title={`Certificate ${made.number}`} /></> : (
        <Load q={q}>{(d) => {
          const problems: string[] = d[kind];
          return (
            <>
              <Panel title="Filled in from the records"><Facts items={[['Name', d.student.name], ['Student ID', d.student.registrationNumber], ['Course', d.student.course], ['Year', d.student.year]]} /></Panel>
              <Tabs label="Awarded for" value={kind} onChange={setKind} items={[['YEAR', 'Completing the year'], ['COURSE', 'Completing the course']]} />
              {d.blocked ? <p className="note bad">A certificate needs full payment. {d.blocked}.</p> : (
                <Panel title="Check and issue">
                  {problems.length > 0 ? <div className="note wait"><p>Look at these first:</p><ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul></div> : <p className="note good">All checks passed.</p>}
                  <Form key={kind} button="Issue certificate" fields={[
                    ...(problems.length ? [{ name: 'reason', label: 'Why do you issue it anyway?', type: 'textarea' as const }] : []),
                    { name: 'completed', label: `I confirm that ${d.student.name} has completed ${kind === 'YEAR' ? 'the year' : 'the course'}.`, type: 'checkbox', required: true, wide: true },
                  ]} run={async (v) => setMade(await api('POST', '/certificates', { ...v, studentId: id, kind }))} />
                </Panel>
              )}
            </>
          );
        }}</Load>
      )}
    </Page>
  );
}

export function MyCertificate() {
  const q = useGet<any[]>('/certificates/mine');
  return (
    <Page title="My certificate" intro="Student Affairs gives you the printed and stamped copy.">
      <Load q={q} empty="Your certificate appears here when you have completed the year or your course and Student Affairs has issued it.">{(rows) => rows.map((c) => (
        <Panel key={c.id} title={`${c.data.course}${c.kind === 'YEAR' ? `, ${c.data.period}` : ''}`} actions={<span className="soft">{c.number}, issued {fmtDate(c.issuedAt)}</span>}>
          <iframe className="viewer !h-auto aspect-[1.4]" src={`/api/certificates/${c.id}/pdf#toolbar=0&navpanes=0&view=FitH`} title={`Certificate ${c.number}`} />
          <a className="btn quiet" href={`/api/certificates/${c.id}/pdf`} target="_blank" rel="noreferrer">Open in a new tab</a>
        </Panel>
      ))}</Load>
    </Page>
  );
}

// ── Monthly class at the office ──

export function MonthlyClasses() {
  const { me } = useMe();
  const q = useGet<any[]>('/office-classes');
  const manage = me.permissions.includes('calendar.manage');
  const student = me.role === 'STUDENT';
  const register = manage || me.permissions.includes('attendance.view') || me.permissions.includes('attendance.record');
  const schools = useGet<any[]>(manage && !me.school ? '/admin/schools' : null);
  return (
    <Page title="Monthly class at the office" intro="Every month, students come to the office for classes with their teachers and leaders." actions={manage && (
      <Pop label="Plan classes">{(close) => (
        <Form button="Plan and tell everyone" initial={{ title: 'Monthly class at the office', months: 3 }} fields={[
          ...(me.school ? [] : [{ name: 'schoolId', label: 'School', type: 'select' as const, options: (schools.data ?? []).map((s) => [s.id, s.name] as [string, string]) }]),
          { name: 'title', label: 'Title' }, { name: 'place', label: 'Place', hint: 'For example the LearnHub office and its room.' }, { name: 'date', label: 'First date', type: 'date', min: today() }, { name: 'months', label: 'Number of months', type: 'number', min: 1, max: 12, hint: 'The same weekday each month, such as every first Saturday.' },
          { name: 'start', label: 'Starts', type: 'time' }, { name: 'end', label: 'Ends', type: 'time' }, { name: 'note', label: 'What to bring or prepare', type: 'textarea', required: false },
        ]} run={async (v) => { const r = await api('POST', '/office-classes', { ...v, start: minutes(v.start), end: minutes(v.end) }); await q.reload(); close(); notify(`Planned: ${r.dates.map((d: string) => fmtDate(d)).join(', ')}`); }} />
      )}</Pop>)}>
      <Load q={q} empty={manage ? 'Plan the first monthly class.' : 'No date is set yet. You will get a message when one is planned.'}>{(rows) => {
        const now = Date.now();
        const next = rows.filter((c) => new Date(c.endsAt).getTime() > now);
        const past = rows.filter((c) => new Date(c.endsAt).getTime() <= now).reverse();
        return (
          <>
            <div className="week">{next.map((c) => (
              <Panel key={c.id} title={fmtDate(c.startsAt)}>
                <article className={`lesson ${c.cancelledAt ? 'off' : ''}`}><h3>{c.title}</h3><p>{fmtTime(c.startsAt)} to {fmtTime(c.endsAt)}</p><p>{c.place}</p>{!me.school && <p className="soft">{c.school.name}</p>}{c.note && <p className={c.cancelledAt ? 'bad' : 'soft'}>{c.cancelledAt ? `Cancelled: ${c.note}` : c.note}</p>}</article>
                {manage && !c.cancelledAt && new Date(c.startsAt).getTime() > now && <Act label="Cancel this date" ask="Reason, as students will read it" done="Cancelled. Everyone was told." run={async (note) => { await api('POST', `/office-classes/${c.id}/cancel`, { note }); await q.reload(); }} />}
                {register && !c.cancelledAt && new Date(c.startsAt).getTime() <= now && <Link href={`/portal/office-classes/${c.id}`}>Take attendance</Link>}
              </Panel>
            ))}</div>
            {next.length === 0 && <p className="empty">No coming date is planned.</p>}
            {past.length > 0 && <Panel title="Earlier classes"><Table caption="Earlier classes" head={['Date', 'Class', 'Place', student ? 'You' : 'Came', '']} empty="" rows={past.map((c) => [fmtDate(c.startsAt), c.title, c.place, c.cancelledAt ? <Tag key="t" is="CANCELLED" /> : student ? (c.mine ? <Tag key="t" is={c.mine} /> : 'Not recorded') : c.marked ? `${c.came} of ${c.marked}` : 'Not recorded',
              register && !c.cancelledAt && <Link key="l" href={`/portal/office-classes/${c.id}`}>Attendance of {fmtDate(c.startsAt)}</Link>])} /></Panel>}
          </>
        );
      }}</Load>
    </Page>
  );
}

export function OfficeRegister({ id }: { id: string }) {
  const { me } = useMe();
  const q = useGet(`/office-classes/${id}/register`);
  const [marks, setMarks] = useState<Record<string, string>>({});
  useEffect(() => { if (q.data) setMarks(Object.fromEntries(q.data.students.map((s: any) => [s.id, s.status ?? 'PRESENT']))); }, [q.data]);
  const edit = (me.permissions.includes('attendance.record') || me.permissions.includes('calendar.manage')) && q.data && !q.data.cancelledAt && new Date(q.data.startsAt) < new Date();
  return (
    <Page title="Attendance at the office" intro={q.data && `${q.data.title}, ${fmtDateTime(q.data.startsAt)}, ${q.data.place}`} actions={<Link className="btn quiet" href="/portal/office-classes">All monthly classes</Link>}>
      <Load q={q}>{(d) => (
        <Panel actions={edit && d.students.length > 0 && <Act kind="" label="Save attendance" done="Attendance saved" run={async () => { await api('PUT', `/office-classes/${id}/register`, { marks: Object.entries(marks).map(([studentId, status]) => ({ studentId, status })) }); await q.reload(); }} />}>
          <Table caption="Attendance" head={['Student', 'Student ID', 'Class', 'Status']} empty="This school has no active student yet." rows={d.students.map((s: any) => [s.name, s.registrationNumber, s.className ?? 'None',
            edit ? <select key="s" aria-label={`Status of ${s.name}`} className="!w-36" value={marks[s.id] ?? ''} onChange={(e) => setMarks({ ...marks, [s.id]: e.target.value })}>{['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'].map((x) => <option key={x} value={x}>{word(x)}</option>)}</select> : s.status ? <Tag key="s" is={s.status} /> : 'Not recorded'])} />
        </Panel>
      )}</Load>
    </Page>
  );
}

// ── Marks that enter the school report ──

const partsOf = (s: any, labels: string[]) => s.parts.filter((p: any) => labels.includes(p.label)).map((p: any) => `${p.marks} / ${p.maxMarks}`).join(', ') || '-';
const COLUMNS: [string, string[]][] = [['Tests', ['Quiz', 'Chapter test']], ['Assignments', ['Assignment']], ['Midterm', ['Midterm']], ['End of term', ['End of term']]];
export const MarkTable = ({ subjects, caption }: { subjects: any[]; caption: string }) => (
  <Table caption={caption} head={['Subject', ...COLUMNS.map(([t]) => t), 'Total', 'Grade']} empty="No subject yet." rows={subjects.map((s) => [<strong key="n">{s.name}</strong>, ...COLUMNS.map(([, l]) => partsOf(s, l)), s.percentage === null ? '-' : `${s.percentage}%`, s.grade ?? '-'])} />
);

/** The school report of this term while it is still being written. */
export function ReportSoFar() {
  const q = useGet('/reports/live/mine');
  return (
    <Panel title="School report, marks so far" actions={q.data && <a className="btn quiet" href="/api/reports/live/mine/pdf">Download marks so far</a>}>
      <p className="soft max-w-prose">Each released test and exam enters this report by itself. It becomes final when your head teacher signs it.</p>
      <Load q={q}>{(r) => <><Facts items={[['Term', `${r.term}, ${r.year}`], ['Class', r.className], ['Average', r.average === null ? 'Not ready' : `${r.average}%`], ['Classes attended', `${r.attendance.attended} of ${r.attendance.total}`]]} /><MarkTable caption="Marks so far" subjects={r.subjects} />{r.notes.length > 1 && <details><summary>How to read this report</summary><ul className="list-disc pl-5 pt-2">{r.notes.map((n: string) => <li key={n}>{n}</li>)}</ul></details>}</>}</Load>
    </Panel>
  );
}

export function MarkSheet() {
  const { me } = useMe();
  const classes = useGet<any[]>('/classes');
  const [chosen, setChosen] = useState('');
  const id = chosen || classes.data?.[0]?.id || '';
  const q = useGet(id ? `/reports/live?classId=${id}` : null);
  return (
    <Page title="School report marks" intro="Marks arrive here by themselves when a test or exam is marked. Nobody copies them by hand.">
      <Load q={classes} empty="No class yet.">{(rows) => <div className="field max-w-sm"><label htmlFor="cls">Class</label><select id="cls" value={id} onChange={(e) => setChosen(e.target.value)}>{rows.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>}</Load>
      {id && <Load q={q}>{(d) => d.students.length === 0 ? <p className="empty">This class has no student yet.</p> : d.students.map((s: any) => (
        <Panel key={s.studentId} title={s.name} actions={<><span className="soft">{s.registrationNumber}</span>{me.role !== 'TEACHER' && <a href={`/api/reports/live/${s.studentId}/pdf`}>School report (PDF)</a>}</>}><MarkTable caption={`Marks of ${s.name}`} subjects={s.subjects} /></Panel>
      ))}</Load>}
    </Page>
  );
}
