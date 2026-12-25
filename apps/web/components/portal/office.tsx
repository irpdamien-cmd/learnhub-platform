'use client';
import Link from 'next/link';
import { useState } from 'react';
import { addDays, api, fmtDate, fmtDateTime, money, today, useGet, word } from '@/lib/api';
import { Act, Bars, Facts, Form, Load, Page, Panel, Pop, Table, Tabs, Tag } from '../ui';
import { LEARNERS } from '@/lib/prices';
import { Papers, Search } from './records';
import { useMe } from './shell';

const learner = (type: string | null) => LEARNERS.find(([t]) => t === type)?.[1] ?? 'Not given';

// ── Applications ──

export function Applications() {
  const [status, setStatus] = useState('SUBMITTED');
  const q = useGet<any[]>(`/applications?status=${status}`);
  return (
    <Page title="Applications">
      <Tabs label="Status" value={status} onChange={setStatus} items={[['SUBMITTED', 'Waiting for review'], ['DOCUMENTS_REQUESTED', 'Documents requested'], ['APPROVED', 'Approved'], ['REJECTED', 'Not approved'], ['', 'All']]} />
      <Panel><Load q={q}>{(rows) => <Table caption="Applications" head={['Reference', 'Name', 'Joining as', 'Course', 'School', 'Study', 'Sent', 'Status', '']} empty="No application here." rows={rows.map((a) => [a.reference, a.user.fullName, learner(a.learnerType), a.combination?.code, a.school?.name, word(a.programme), fmtDate(a.submittedAt), <Tag key="s" is={a.status} />, <Link key="o" href={`/portal/applications/${a.id}`}>Open {a.reference}</Link>])} />}</Load></Panel>
    </Page>
  );
}

const LABELS: Record<string, string> = {
  fullName: 'Full name', birthDate: 'Date of birth', gender: 'Gender', nationality: 'Nationality', idType: 'Identity document', idNumber: 'ID number', phone: 'Phone', otherPhone: 'Second phone', province: 'Province', district: 'District', sector: 'Sector', cell: 'Cell', village: 'Village',
  relationship: 'Relationship', email: 'Email', address: 'Address', previousSchool: 'Last school', highestLevel: 'Highest level', oLevelYear: 'O-Level year', oLevelIndex: 'O-Level index', aLevelYear: 'A-Level year', aLevelCombination: 'A-Level combination', aLevelIndex: 'A-Level index', examYear: 'Exam year', privateCandidate: 'Private candidate', currentClass: 'Class at school', education: 'Highest education', occupation: 'Work',
};
const facts = (o: Record<string, unknown>): [string, string][] => Object.entries(o).map(([k, v]) => [LABELS[k] ?? k, typeof v === 'boolean' ? (v ? 'Yes' : 'No') : /^[A-Z_]{3,}$/.test(String(v)) && k !== 'idNumber' ? word(String(v)) : String(v ?? '')]);

export function ApplicationDetail({ id }: { id: string }) {
  const q = useGet(`/applications/${id}`);
  const [doc, setDoc] = useState<any>(null);
  const decide = async (body: object) => { await api('POST', `/applications/${id}/decide`, body); await q.reload(); };
  return (
    <Page title={q.data ? `${q.data.reference}: ${q.data.user.fullName}` : 'Application'} actions={<>{q.data && <a className="btn" href={`/api/records/applications/${id}/registration-form`}>Download registration form</a>}<Link className="btn quiet" href="/portal/applications">All applications</Link></>}>
      <Load q={q}>{(a) => (
        <>
          <Panel title="Request" actions={<Tag is={a.status} />}><Facts items={[['Joining as', learner(a.learnerType)], ['School', a.school.name], ['Course', `${a.combination.code}: ${a.combination.name}`], ['Study', word(a.programme)], ['Sent', fmtDateTime(a.submittedAt)], ['Email', a.user.email], ['Registration number', a.user.student?.registrationNumber ?? 'Not issued']]} />{a.decisionNote && <p className="note">{a.decisionNote}</p>}</Panel>
          <Panel title="Checks">{a.eligibility.eligible ? <p className="note good">All automatic checks passed. Compare the documents before you decide.</p> : <div className="note wait"><p>Look at these before you decide:</p><ul>{a.eligibility.problems.map((p: string) => <li key={p}>{p}</li>)}</ul></div>}</Panel>
          <Panel title="Documents">
            <Table caption="Documents" head={['Document', 'File', 'Status', 'Note', '']} empty="No document." rows={a.documents.map((d: any) => [
              word(d.type), <button key="v" type="button" className="underline" onClick={() => setDoc(d)}>{d.fileName}</button>, <Tag key="t" is={d.status} />, d.note,
              <div key="a" className="row"><a href={`/api/applications/documents/${d.id}?as=pdf`}>PDF copy</a>{a.status === 'SUBMITTED' && <>
                {d.status !== 'ACCEPTED' && <Act label={`Accept ${word(d.type).toLowerCase()}`} run={async () => { await api('POST', `/applications/documents/${d.id}/review`, { status: 'ACCEPTED' }); await q.reload(); }} />}
                {d.status !== 'REJECTED' && <Act label="Reject" ask="What is wrong with it?" run={async (note) => { await api('POST', `/applications/documents/${d.id}/review`, { status: 'REJECTED', note }); await q.reload(); }} />}</>}</div>,
            ])} />
            {doc && <div className="stack"><h3>{word(doc.type)}</h3>{doc.mime === 'application/pdf' ? <iframe className="viewer" src={`/api/applications/documents/${doc.id}`} title={doc.fileName} />
              // eslint-disable-next-line @next/next/no-img-element
              : <img src={`/api/applications/documents/${doc.id}`} alt={`${word(doc.type)} sent by the applicant`} className="max-h-[80dvh] rounded-lg" />}</div>}
          </Panel>
          <div className="cols"><Panel title="Applicant"><Facts items={facts(a.personal)} /></Panel>{Object.keys(a.guardian).length > 0 && <Panel title="Parent or guardian"><Facts items={facts(a.guardian)} /></Panel>}{Object.keys(a.academic).length > 0 && <Panel title="Past studies"><Facts items={facts(a.academic)} /></Panel>}</div>
          {a.status === 'SUBMITTED' && (
            <Panel title="Decision"><div className="row">
              {a.eligibility.eligible ? <Act kind="" label="Approve" confirm="The student is told how much to pay. The registration number is issued after the first payment is confirmed." run={() => decide({ decision: 'APPROVE' })} done="Approved" />
                : <Act kind="" label="Approve anyway" ask="Some checks did not pass. Why do you approve?" run={(t) => decide({ decision: 'APPROVE', overrideReason: t })} done="Approved" />}
              <Act label="Ask for documents" ask="What should the applicant send?" run={(t) => decide({ decision: 'REQUEST_DOCUMENTS', note: t })} done="The applicant was asked" />
              <Act kind="danger" label="Do not approve" ask="Reason, as the applicant will read it" run={(t) => decide({ decision: 'REJECT', note: t })} done="Decision sent" />
            </div></Panel>
          )}
          <Panel title="History"><ul className="list">{a.events.map((e: any) => <li key={e.id}><span>{word(e.kind)}{e.note ? `: ${e.note}` : ''}</span><span className="soft">{fmtDateTime(e.at)}</span></li>)}</ul></Panel>
        </>
      )}</Load>
    </Page>
  );
}

// ── Students ──

export function Students() {
  const { me } = useMe();
  const can = (p: string) => me.permissions.includes(p);
  const [text, setText] = useState('');
  const [only, setOnly] = useState('');
  const q = useGet<any[]>(`/students?q=${encodeURIComponent(text)}${only ? '&unassigned=1' : ''}`);
  const classes = useGet<any[]>(can('students.manage') ? '/classes' : null);
  return (
    <Page title="Students" actions={<Search label="Name or number" onSearch={setText} />}>
      <Tabs label="Show" value={only} onChange={setOnly} items={[['', 'All students'], ['1', 'Without a class']]} />
      <Panel><Load q={q}>{(rows) => <Table caption="Students" head={['Name', 'Number', 'Kind', 'School', 'Course', 'Class', 'Status', '']} empty="No student found." rows={rows.map((s) => [
        s.user.fullName, s.registrationNumber ?? 'Not issued', learner(s.learnerType), s.school.name, s.subjectIds.length ? `${s.combination.code}, only ${s.combination.subjects.filter((x: any) => s.subjectIds.includes(x.subject.id)).map((x: any) => x.subject.name).join(', ')}` : s.combination.code, s.class?.name ?? 'None', <Tag key="t" is={s.status} />,
        <div key="a" className="row min-w-52">
          {can('students.records') && <Pop kind="quiet" label="Papers" title={`Papers of ${s.user.fullName}`}>{() => <Papers s={s} />}</Pop>}
          {can('finance.view') && <Link href={`/portal/accounts/${s.id}`}>Account</Link>}
          {can('students.manage') && s.registrationNumber && <Pop kind="quiet" label="Change" title={s.user.fullName}>{(close) => (
            <Form button="Save" initial={{ classId: s.class?.id, status: s.status }} fields={[
              { name: 'classId', label: 'Class', type: 'select', required: false, options: (classes.data ?? []).filter((c) => c.combination.id === s.combination.id && c.school.name === s.school.name).map((c) => [c.id, `${c.name} (${c._count.students} of ${c.capacity})`]) },
              { name: 'status', label: 'Status', type: 'select', options: ['ACTIVE', 'SUSPENDED', 'COMPLETED', 'WITHDRAWN'].map((x) => [x, word(x)]) },
            ]} run={async (v) => { await api('PATCH', `/students/${s.id}`, { classId: v.classId ?? null, status: v.status }); await q.reload(); close(); }} />
          )}</Pop>}
          {can('students.manage') && s.combination.subjects.length > 1 && <Pop kind="quiet" label="Subjects" title={`Subjects of ${s.user.fullName}`}>{(close) => <StudentSubjects s={s} done={async () => { await q.reload(); close(); }} />}</Pop>}
          {can('students.correct_number') && s.registrationNumber && <Pop kind="quiet" label="Correct number" title={`Correct the number of ${s.user.fullName}`}>{(close) => (
            <Form button="Correct number" initial={{ registrationNumber: s.registrationNumber }} fields={[{ name: 'registrationNumber', label: 'Registration number' }, { name: 'reason', label: 'Reason', type: 'textarea' }]} run={async (v) => { await api('POST', `/students/${s.id}/registration-number`, v); await q.reload(); close(); }} />
          )}</Pop>}
        </div>,
      ])} />}</Load></Panel>
    </Page>
  );
}

/** Choose the subjects a student takes. None ticked means the whole course. */
function StudentSubjects({ s, done }: { s: any; done: () => Promise<void> }) {
  const [error, setError] = useState('');
  return (
    <form className="form" onSubmit={async (e) => {
      e.preventDefault();
      const picked = new FormData(e.currentTarget).getAll('subject').map(String);
      try { await api('PATCH', `/students/${s.id}`, { subjectIds: picked.length === s.combination.subjects.length ? [] : picked }); await done(); } catch (err) { setError((err as Error).message); }
    }}>
      {error && <p className="note bad wide" role="alert">{error}</p>}
      <fieldset className="field wide"><legend>Subjects this student takes</legend>
        {s.combination.subjects.map((x: any) => <label key={x.subject.id} className="flex items-center gap-2"><input type="checkbox" name="subject" value={x.subject.id} defaultChecked={!s.subjectIds.length || s.subjectIds.includes(x.subject.id)} />{x.subject.name}</label>)}
        <p className="soft">Tick every subject for the whole course. The student sees lessons, tests and the timetable of the ticked subjects only.</p>
      </fieldset>
      <div className="wide"><button className="btn">Save subjects</button></div>
    </form>
  );
}

export function Enquiries() {
  const q = useGet<any[]>('/public/enquiries');
  return (
    <Page title="Enquiries" intro="Messages from the contact page. Each one is also sent to the LearnHub email address.">
      <Load q={q} empty="No message yet.">{(rows) => rows.map((e) => (
        <Panel key={e.id} title={e.name} actions={<Tag is={e.handledAt ? 'COMPLETED' : 'PENDING'}>{e.handledAt ? 'Answered' : 'New'}</Tag>}>
          <p className="max-w-prose whitespace-pre-wrap">{e.message}</p>
          <div className="row"><a href={`mailto:${e.email}`}>{e.email}</a>{e.phone && <a href={`tel:${e.phone}`}>{e.phone}</a>}<span className="soft">{fmtDateTime(e.createdAt)}</span>{!e.handledAt && <Act label="Mark as answered" run={async () => { await api('POST', `/public/enquiries/${e.id}/handled`, {}); await q.reload(); }} />}</div>
        </Panel>
      ))}</Load>
    </Page>
  );
}

// ── Payments ──

export function Payments() {
  const { me } = useMe();
  const [status, setStatus] = useState('PENDING');
  const q = useGet<any[]>(`/finance/claims?status=${status}`);
  return (
    <Page title="Payments" intro="Find each payment in the bank records before you confirm it.">
      <Tabs label="Status" value={status} onChange={setStatus} items={[['PENDING', 'Waiting'], ['VERIFIED', 'Confirmed'], ['REJECTED', 'Not confirmed']]} />
      <Panel><Load q={q}>{(rows) => <Table caption="Payments" head={['Paid on', 'Student', 'Amount', 'For', 'By', 'Reference', 'Proof', '']} empty={status === 'PENDING' ? 'No payment is waiting.' : 'Nothing here.'} rows={rows.map((c) => [
        fmtDate(c.paidAt), <Link key="s" href={`/portal/accounts/${c.student.id}`}>{c.student.user.fullName}</Link>, <strong key="m">{money(c.amount)}</strong>, c.session ? `Personal session, ${c.session.subject.name}, ${fmtDateTime(c.session.startsAt)}` : 'Fees', word(c.channel), c.reference,
        c.evidenceKey ? <a key="e" href={`/api/finance/claims/${c.id}/evidence`} target="_blank" rel="noreferrer">See proof</a> : 'None',
        status === 'PENDING' ? me.permissions.includes('finance.verify') && <div key="a" className="row">
          <Pop label="Confirm" title={`Confirm ${money(c.amount)} from ${c.student.user.fullName}`}>{(close) => (
            <Form button="Confirm payment" done="Payment confirmed. The receipt is ready." fields={[{ name: 'checkedAgainstRecords', label: `I found ${c.reference} for ${money(c.amount)} in the official records.`, type: 'checkbox', required: true, wide: true }, { name: 'rraNumber', label: 'RRA receipt number', required: false }]}
              run={async (v) => { await api('POST', `/finance/claims/${c.id}/verify`, v); close(); await q.reload(); }} />
          )}</Pop>
          <Act label="Not found" ask="Tell the student what is wrong" run={async (note) => { await api('POST', `/finance/claims/${c.id}/reject`, { note }); await q.reload(); }} />
        </div> : c.reviewNote,
      ])} />}</Load></Panel>
    </Page>
  );
}

export function Accounts() {
  const [text, setText] = useState('');
  const q = useGet<any[]>(`/finance/students?q=${encodeURIComponent(text)}`);
  return (
    <Page title="Student accounts" actions={<Search label="Name or number" onSearch={setText} />}>
      <Panel title="Export the ledger"><form className="row" action="/api/finance/export.csv"><label className="row">From <input type="date" name="from" required defaultValue={addDays(today(), -30)} className="!w-44" /></label><label className="row">To <input type="date" name="to" required defaultValue={today()} className="!w-44" /></label><button className="btn quiet">Download for Excel</button></form></Panel>
      <Panel><Load q={q}>{(rows) => <Table caption="Accounts" head={['Student', 'Number', 'School', 'Fees', 'Paid', 'Balance', 'Overdue']} empty="No student found." rows={rows.map((s) => [<Link key="n" href={`/portal/accounts/${s.id}`}>{s.name}</Link>, s.registrationNumber ?? 'Not issued', s.school, money(s.totalFees), money(s.paid), money(s.balance), s.overdueAmount > 0 ? <Tag key="o" is="OVERDUE">{money(s.overdueAmount)}</Tag> : 'No'])} />}</Load></Panel>
    </Page>
  );
}

export function AccountDetail({ id }: { id: string }) {
  const { me } = useMe();
  const q = useGet(`/finance/students/${id}`);
  const may = (p: string) => me.permissions.includes(p);
  return (
    <Page title={q.data?.student.name ?? 'Student account'} actions={<Link className="btn quiet" href="/portal/accounts">All accounts</Link>}>
      <Load q={q}>{(a) => (
        <>
          <Panel actions={<div className="row">
            {may('finance.record') && <Pop label="Record a payment">{(close) => <Form button="Record payment" done="Recorded. Another person must confirm it." initial={{ channel: 'CASH', paidAt: today() }} fields={[{ name: 'amount', label: 'Amount in RWF', type: 'number', min: 1 }, { name: 'channel', label: 'Paid by', type: 'select', options: ['EKASH', 'MOMO', 'BANK', 'CASH'].map((x) => [x, word(x)]) }, { name: 'reference', label: 'Reference' }, { name: 'paidAt', label: 'Date paid', type: 'date', max: today() }]} run={async (v) => { await api('POST', `/finance/students/${id}/payments`, v); await q.reload(); close(); }} />}</Pop>}
            {may('finance.request_adjustment') && <Pop kind="quiet" label="Ask for a discount or refund">{(close) => <Form button="Send request" done="Sent to the Main Administrator" fields={[{ name: 'kind', label: 'Type', type: 'select', options: [['DISCOUNT', 'Discount'], ['REFUND', 'Refund']] }, { name: 'amount', label: 'Amount in RWF', type: 'number', min: 1 }, { name: 'reason', label: 'Reason', type: 'textarea' }]} run={async (v) => { await api('POST', '/finance/adjustments', { ...v, studentId: id }); close(); }} />}</Pop>}
          </div>} title="Balance">
            <p className="big-number">{money(a.summary.balance)}</p>
            <Facts items={[['Total fees', money(a.summary.totalFees)], ['Paid', money(a.summary.paid)], ['Overdue', money(a.summary.overdueAmount)], ['Personal sessions to pay', money(a.summary.sessionsDue)], ['Registration number', a.student.registrationNumber ?? 'Not issued'], ['School', a.student.school], ['Status', word(a.student.status)]]} />
          </Panel>
          <Panel title="When to pay"><Table caption="Payment plan" head={['Term', 'Part', 'Pay in total', 'By', 'Status']} empty="No plan yet." rows={a.summary.schedule.map((s: any) => [s.term, s.label, money(s.cumulative), fmtDate(s.dueOn), <Tag key="s" is={s.status} />])} /></Panel>
          <Panel title="Ledger"><Table caption="Ledger" head={['No', 'Date', 'What', 'Reference', 'Amount', 'Receipt', '']} empty="Nothing yet." rows={a.entries.map((e: any) => [e.number, fmtDate(e.createdAt), e.description, e.reference, money(e.amount), e.receipt && <a key="r" href={`/api/finance/receipts/${e.receipt.id}`}>{e.receipt.number}</a>,
            e.reversed ? <Tag key="x">Reversed</Tag> : e.kind !== 'REVERSAL' && may('finance.request_adjustment') && <Act key="x" label="Ask to reverse" ask="Why must this entry be reversed?" done="Sent to the Main Administrator" run={(reason) => api('POST', '/finance/adjustments', { kind: 'REVERSAL', targetEntryId: e.id, reason })} />])} /></Panel>
          <Panel title="Payment details received"><Table caption="Claims" head={['Date', 'Amount', 'Reference', 'Status', 'Note']} empty="None." rows={a.claims.map((c: any) => [fmtDate(c.paidAt), money(c.amount), c.reference, <Tag key="s" is={c.status} />, c.reviewNote])} /></Panel>
        </>
      )}</Load>
    </Page>
  );
}

export function FinanceOverview() {
  const q = useGet('/finance/overview');
  const month = (m: string) => new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${m}-01`));
  return (
    <Page title="Money overview">
      <Load q={q}>{(d) => (
        <>
          <Panel><Facts items={[['Fees charged', money(d.expected)], ['Collected', money(d.collected)], ['Still to collect', money(d.outstanding)], ['Collected so far', d.expected ? `${Math.round((d.collected / d.expected) * 100)}%` : 'No fees charged'], ['Payments waiting', d.pendingClaims]]} /></Panel>
          <Panel title="Personal sessions"><Facts items={[['Charged', money(d.sessions.charged)], ['Collected', money(d.sessions.paid)], ['Still to collect', money(Math.max(0, d.sessions.charged - d.sessions.paid))]]} /><p className="soft">These amounts are not part of the fees above.</p></Panel>
          <div className="cols">
            <Panel title="Students"><Bars label="Students by payment" items={[['Paid in full', d.fullyPaid], ['Paid in part', d.partlyPaid], ['Not paid', d.unpaid], ['Overdue', d.overdue]]} /></Panel>
            <Panel title="Collected each month"><Bars label="Collected each month" format={money} items={Object.entries(d.byMonth as Record<string, number>).sort().slice(-12).map(([m, n]) => [month(m), n])} /></Panel>
            <Panel title="Collected by course"><Bars label="Collected by course" format={money} items={Object.entries(d.byCombination as Record<string, number>).sort((a, b) => b[1] - a[1])} /></Panel>
            <Panel title="Fees charged each term"><Bars label="Fees charged each term" format={money} items={Object.entries(d.expectedByTerm as Record<string, number>).sort()} /></Panel>
            <Panel title="Collected in the last 30 days"><Bars label="Collected each day" format={money} items={Object.entries(d.byDay as Record<string, number>).filter(([, n]) => n).reverse().map(([x, n]) => [fmtDate(x), n])} /></Panel>
          </div>
        </>
      )}</Load>
    </Page>
  );
}

export function Corrections() {
  const { me } = useMe();
  const q = useGet<any[]>('/finance/adjustments');
  const decide = async (id: string, approve: boolean) => { await api('POST', `/finance/adjustments/${id}/decide`, { approve }); await q.reload(); };
  return (
    <Page title="Corrections" intro="The ledger is never edited. A correction adds a new line after the Main Administrator agrees. Start one from a student’s account.">
      <Panel><Load q={q}>{(rows) => <Table caption="Corrections" head={['Asked on', 'Student', 'Type', 'Amount', 'Reason', 'Status', '']} empty="No correction was asked for." rows={rows.map((r) => [fmtDate(r.createdAt), r.student, word(r.kind), money(r.amount), r.reason, <Tag key="s" is={r.status} />,
        r.status === 'PENDING' && me.permissions.includes('finance.adjust') && <div key="a" className="row"><Act kind="" label="Agree" confirm={`${word(r.kind)} of ${money(r.amount)} for ${r.student}. This adds a line to the ledger.`} run={() => decide(r.id, true)} /><Act label="Refuse" confirm="The ledger stays as it is." run={() => decide(r.id, false)} /></div>])} />}</Load></Panel>
    </Page>
  );
}
