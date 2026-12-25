'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { addDays, api, fmtDate, fmtDateTime, money, today, useGet, word } from '@/lib/api';
import { Act, Facts, type Field, Form, Load, notify, Page, Panel, Table, Tabs, Tag } from '../ui';
import { fits, LEARNERS, onlyFor } from '@/lib/prices';
import { Who } from '../who';
import { YouTube } from '../youtube';
import { ReportSoFar } from './records';
import { useMe } from './shell';

// ── Application ──

const personal = (candidate: boolean): Field[] => [
  { name: 'fullName', label: 'Full name', auto: 'name', hint: candidate ? 'As written on your ID.' : 'As written on the school papers.' }, { name: 'birthDate', label: 'Date of birth', type: 'date', auto: 'bday' },
  { name: 'gender', label: 'Gender', type: 'select', options: [['FEMALE', 'Female'], ['MALE', 'Male']] }, { name: 'nationality', label: 'Nationality' },
  { name: 'idType', label: 'Identity document', type: 'select', required: candidate, options: [['NATIONAL_ID', 'National ID'], ['PASSPORT', 'Passport']] }, { name: 'idNumber', label: 'ID or passport number', required: candidate },
  { name: 'phone', label: 'Phone', type: 'tel', auto: 'tel' }, { name: 'otherPhone', label: 'Second phone', type: 'tel', required: false },
  { name: 'province', label: 'Province' }, { name: 'district', label: 'District' }, { name: 'sector', label: 'Sector' }, { name: 'cell', label: 'Cell' }, { name: 'village', label: 'Village', required: false },
];
const GUARDIAN: Field[] = [
  { name: 'fullName', label: 'Parent or guardian’s full name' }, { name: 'relationship', label: 'Relationship to you' }, { name: 'phone', label: 'Their phone', type: 'tel' },
  { name: 'otherPhone', label: 'Their second phone', type: 'tel', required: false }, { name: 'email', label: 'Their email', type: 'email', required: false }, { name: 'address', label: 'Their address', wide: true },
];
const CANDIDATE: Field[] = [
  { name: 'previousSchool', label: 'Last school you attended' }, { name: 'highestLevel', label: 'Highest level you finished', type: 'select', options: [['O_LEVEL', 'O-Level'], ['A_LEVEL', 'A-Level']] },
  { name: 'oLevelYear', label: 'Year you finished O-Level', type: 'number', min: 1970, max: 2100 }, { name: 'oLevelIndex', label: 'O-Level index number', required: false },
  { name: 'aLevelYear', label: 'Year you finished A-Level', type: 'number', required: false, min: 1970, max: 2100 }, { name: 'aLevelCombination', label: 'A-Level combination', required: false },
  { name: 'examYear', label: 'Year you will sit the national exam', type: 'number', min: 2026, max: 2100 },
];
/** Each kind of student answers different questions about their studies. */
const ACADEMIC: Record<string, Field[]> = {
  PRIMARY: [{ name: 'previousSchool', label: 'Your school' }],
  SECONDARY: [
    { name: 'previousSchool', label: 'Your school' }, { name: 'currentClass', label: 'Your class', type: 'select', required: false, options: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'].map((c) => [c, c]) },
    { name: 'oLevelYear', label: 'Year you finished O-Level', type: 'number', required: false, min: 1970, max: 2100 }, { name: 'oLevelIndex', label: 'O-Level index number', required: false }, { name: 'examYear', label: 'Year you will sit the national exam', type: 'number', required: false, min: 2026, max: 2100 },
  ],
  PRIVATE_CANDIDATE: CANDIDATE,
  PROFESSIONAL: [{ name: 'education', label: 'Highest education', required: false, hint: 'For example A0 in Accounting.' }, { name: 'occupation', label: 'Your work', required: false }],
};
const learnerName = (type: string) => LEARNERS.find(([t]) => t === type)?.[1];
const STEPS: [string, string][] = [['course', 'Course'], ['personal', 'About you'], ['guardian', 'Parent or guardian'], ['academic', 'Your studies'], ['documents', 'Documents'], ['send', 'Check and send']];

export function Application() {
  const q = useGet('/application');
  const site = useGet('/public/site');
  return <Page title="My application"><Load q={q}>{(app) => <Load q={site}>{(s) => <ApplicationBody app={app} site={s} reload={q.reload} />}</Load>}</Load></Page>;
}

/** A student may take the whole course or only some of its subjects, for example to repeat one. */
function SubjectChoice({ subjects, chosen }: { subjects: { id: string; name: string }[]; chosen: string[] }) {
  const [some, setSome] = useState(chosen.length > 0);
  return (
    <fieldset className="field wide">
      <legend>Subjects</legend>
      <label className="flex items-center gap-2"><input type="radio" name="some" value="" checked={!some} onChange={() => setSome(false)} />All subjects of the course</label>
      <label className="flex items-center gap-2"><input type="radio" name="some" value="1" checked={some} onChange={() => setSome(true)} />Only some subjects, for example to repeat one</label>
      {some && <div className="grid gap-1 pl-6">{subjects.map((s) => <label key={s.id} className="flex items-center gap-2"><input type="checkbox" name="subject" value={s.id} defaultChecked={chosen.includes(s.id)} />{s.name}</label>)}</div>}
      {some && <p className="soft">Your lessons, tests and timetable will show only these subjects. The school will tell you the fees for your choice.</p>}
    </fieldset>
  );
}

function ApplicationBody({ app, site, reload }: { app: any; site: any; reload: () => Promise<void> }) {
  const { reload: reloadMe } = useMe();
  const [step, setStep] = useState(app.status === 'DOCUMENTS_REQUESTED' ? 'documents' : 'course');
  const [courseId, setCourseId] = useState<string>(app.combinationId ?? '');
  const [type, setType] = useState<string>(app.learnerType ?? '');
  useEffect(() => {
    const code = sessionStorage.getItem('course');
    const wanted = !app.combinationId && site.combinations.find((c: any) => c.code === code);
    if (!wanted) return;
    if (app.learnerType && !fits(app.learnerType, wanted.kind)) return;
    setCourseId(wanted.id);
    if (!app.learnerType) setType(onlyFor(wanted.kind) ?? '');
  }, [app.combinationId, app.learnerType, site.combinations]);
  const candidate = app.learnerType === 'PRIVATE_CANDIDATE';
  const course = site.combinations.find((c: any) => c.id === courseId);

  if (app.status === 'SUBMITTED') return <div className="note"><p>We received your application <strong>{app.reference}</strong> on {fmtDate(app.submittedAt)}.</p><p>The Student Affairs office is checking it. We will email you the decision.</p></div>;
  if (app.status === 'APPROVED') return <div className="note good"><p>Your application {app.reference} is approved.</p><Link className="btn" href="/portal/fees">Go to my fees</Link></div>;
  if (app.status === 'REJECTED') return <div className="note bad"><p>We could not accept application {app.reference}.</p><p>{app.decisionNote}</p><p>Write to us if you have questions.</p></div>;

  const onlyDocs = app.status === 'DOCUMENTS_REQUESTED';
  const saver = (section: string, next: string) => async (v: any) => { await api('PATCH', '/application', { [section]: v }); await reload(); setStep(next); };
  return (
    <>
      {onlyDocs && <div className="note wait"><p>We need something more: {app.decisionNote}</p><p>Add the documents, then send your application again.</p></div>}
      <Tabs label="Application steps" items={onlyDocs ? STEPS.slice(4) : app.learnerType ? STEPS : STEPS.slice(0, 1)} value={step} onChange={setStep} />
      {step === 'course' && (
        <Panel title="Who you are, and your course">
          <form className="form" onSubmit={async (e) => {
            e.preventDefault();
            const d = new FormData(e.currentTarget);
            try {
              const picked = d.getAll('subject').map(String);
              const all = (course?.subjects ?? []).length;
              await api('PATCH', '/application', { learnerType: type, schoolId: d.get('schoolId'), programme: d.get('programme'), combinationId: courseId, noticeAccepted: d.get('notice') !== null, subjectIds: d.get('some') && picked.length && picked.length < all ? picked : [] });
              sessionStorage.removeItem('course');
              await reload();
              setStep('personal');
            } catch (err) { notify((err as Error).message, true); }
          }}>
            <Who value={type} onChange={(t) => { setType(t); if (course && !fits(t, course.kind)) setCourseId(''); }} />
            <div className="field"><label htmlFor="sch">School</label><select id="sch" name="schoolId" required defaultValue={app.schoolId ?? site.schools[0]?.id}>{site.schools.map((s: any) => <option key={s.id} value={s.id}>{s.name}{s.district ? `, ${s.district}` : ''}</option>)}</select></div>
            <div className="field"><label htmlFor="crs">Course</label><select id="crs" required value={courseId} disabled={!type} onChange={(e) => setCourseId(e.target.value)}><option value="" disabled>{type ? 'Choose' : 'First say who is joining'}</option>{site.combinations.filter((c: any) => fits(type, c.kind)).map((c: any) => <option key={c.id} value={c.id}>{c.code}: {c.name}</option>)}</select></div>
            <div className="field"><label htmlFor="prg">How you want to study</label><select id="prg" name="programme" required defaultValue={app.programme ?? ''}><option value="" disabled>Choose</option>{['DAY', 'ONLINE', 'WEEKEND', 'EVENING', 'HOME_OUTREACH'].map((p) => <option key={p} value={p}>{word(p)}</option>)}</select></div>
            {course && course.subjects.length > 1 && <SubjectChoice key={courseId} subjects={course.subjects.map((x: any) => x.subject)} chosen={app.combinationId === courseId ? app.subjectIds : []} />}
            {course?.notice && <div className="note wait wide"><p>{course.notice}</p><label className="flex items-start gap-3"><input type="checkbox" name="notice" required defaultChecked={app.noticeAccepted && app.combinationId === courseId} />I have read this and want to continue.</label></div>}
            <div className="wide"><button className="btn">Save and continue</button></div>
          </form>
        </Panel>
      )}
      {step === 'personal' && <Panel title="About you"><Form key="p" fields={personal(candidate)} initial={app.personal} button="Save and continue" run={saver('personal', 'guardian')} /></Panel>}
      {step === 'guardian' && <Panel title={app.learnerType === 'PROFESSIONAL' ? 'Someone we can call' : 'Parent or guardian'}><Form key="g" fields={app.learnerType === 'PROFESSIONAL' ? [{ ...GUARDIAN[0]!, label: 'Their full name', required: false }, ...GUARDIAN.slice(1).map((f) => ({ ...f, required: false }))] : GUARDIAN} initial={app.guardian} button="Save and continue" run={saver('guardian', 'academic')} /></Panel>}
      {step === 'academic' && <Panel title="Your studies"><Form key="a" fields={ACADEMIC[app.learnerType] ?? CANDIDATE} initial={app.academic} button="Save and continue" run={saver('academic', 'documents')} /></Panel>}
      {step === 'documents' && <Documents app={app} reload={reload} next={() => setStep('send')} />}
      {step === 'send' && (
        <Panel title="Check and send">
          {missingDocuments(app).length > 0 && <div className="note wait"><p>You still need to add: {missingDocuments(app).map((d) => word(d)).join(', ')}.</p></div>}
          <Facts items={[['Joining as', learnerName(app.learnerType)], ['School', app.school?.name], ['Course', app.combination?.name], ['Study', word(app.programme)], ['Name', app.personal.fullName], ...(candidate ? [['ID number', app.personal.idNumber], ['Exam year', app.academic.examYear]] as [string, string][] : []), ['Phone', app.personal.phone], ...(app.learnerType === 'PROFESSIONAL' ? [] : [['Parent or guardian', app.guardian.fullName], ['School attended', app.academic.previousSchool]] as [string, string][]), ['Documents', app.documents.length]]} />
          <Form fields={[{ name: 'true', label: 'Everything here is true and complete.', type: 'checkbox', required: true }]} button="Send my application" run={async () => { await api('POST', '/application/submit', {}); await reload(); await reloadMe(); }} />
        </Panel>
      )}
    </>
  );
}

function missingDocuments(app: any): string[] {
  const have = new Set(app.documents.filter((d: any) => d.status !== 'REJECTED').map((d: any) => d.type));
  if (have.has('PASSPORT')) have.add('NATIONAL_ID');
  return app.requiredDocuments.filter((d: string) => !have.has(d));
}

function Documents({ app, reload, next }: { app: any; reload: () => Promise<void>; next: () => void }) {
  const missing = missingDocuments(app);
  const types = ['NATIONAL_ID', 'PASSPORT', 'PASSPORT_PHOTO', 'O_LEVEL_RESULT', 'A_LEVEL_RESULT', 'PREVIOUS_ACADEMIC', 'OTHER'];
  return (
    <Panel title="Documents" actions={<button className="btn" onClick={next}>Continue</button>}>
      {missing.length > 0 ? <p>Still to add: <strong>{missing.map((d) => word(d)).join(', ')}</strong>.{missing.includes('NATIONAL_ID') && ' A passport can replace the national ID.'}</p> : <p>You have added every document we need.</p>}
      {app.learnerType !== 'PRIVATE_CANDIDATE' && <p className="soft">Your ID and your S3 or S6 result slips are optional. Add them if you have them.</p>}
      <Table caption="Documents you added" head={['Document', 'File', 'Status', 'Note', '']} empty="You have not added a document yet." rows={app.documents.map((d: any) => [
        word(d.type), <a key="f" href={`/api/application/documents/${d.id}`} target="_blank" rel="noreferrer">{d.fileName}</a>, <Tag key="t" is={d.status} />, d.note,
        d.status !== 'ACCEPTED' && <Act key="x" label="Remove" confirm={`Remove ${d.fileName}?`} run={async () => { await api('DELETE', `/application/documents/${d.id}`); await reload(); }} />,
      ])} />
      <Form button="Add document" done="Document added" fields={[{ name: 'type', label: 'Type of document', type: 'select', options: types.map((t) => [t, word(t)]) }, { name: 'file', label: 'File', type: 'file', accept: 'application/pdf,image/png,image/jpeg', hint: 'PDF, JPG or PNG, up to 10 MB. The photo must be JPG or PNG.' }]}
        run={async (v) => { const f = new FormData(); f.append('file', v.file); await api('POST', `/application/documents?type=${v.type}`, f); await reload(); }} />
    </Panel>
  );
}

// ── Fees ──

export function Fees() {
  const q = useGet('/finance/mine');
  const { reload: reloadMe } = useMe();
  return (
    <Page title="My fees">
      <Load q={q}>{(a) => (
        <>
          {!a.student.registrationNumber && <div className="note wait"><p>Your application is approved. Pay at least <strong>{money(a.initial.amount)}</strong> by {fmtDate(a.initial.dueOn)} to receive your registration number and open your lessons.</p></div>}
          <div className="cols">
            <Panel title="Balance">
              <p className="big-number">{money(a.summary.balance)}</p>
              <Facts items={[['Total fees', money(a.summary.totalFees)], ['Paid and confirmed', money(a.summary.paid)]]} />
              {a.summary.sessionsDue > 0 && <p className="note wait">You also have {money(a.summary.sessionsDue)} to pay for personal sessions. <Link href="/portal/sessions">Pay for a session</Link></p>}
              {a.summary.next ? <p>Next: <strong>{money(a.summary.next.amount)}</strong> by {fmtDate(a.summary.next.dueOn)} ({a.summary.next.label.toLowerCase()}).</p> : <p>You have nothing to pay now.</p>}
            </Panel>
            <Panel title="Pay with eKash">
              <HowToPay to={a.payTo} />
              <h3>After you have paid</h3>
              <p>Tell us about the payment here. It counts after an accountant confirms it.</p>
              <PayForm done={async () => { await q.reload(); await reloadMe(); }} />
            </Panel>
          </div>
          <Panel title="Payments you told us about"><Table caption="Your payments" head={['Date', 'Amount', 'For', 'Reference', 'Status', 'Note']} empty="None yet." rows={a.claims.map((c: any) => [fmtDate(c.paidAt), money(c.amount), c.session ? `Personal session, ${c.session.subject.name}` : 'Fees', c.reference, <Tag key="s" is={c.status} />, c.reviewNote])} /></Panel>
          <Panel title="When to pay"><Table caption="Payment plan" head={['Term', 'Part', 'Pay in total', 'By', 'Status']} empty="No plan yet." rows={a.summary.schedule.map((s: any) => [s.term, s.label, money(s.cumulative), fmtDate(s.dueOn), <Tag key="s" is={s.status} />])} /></Panel>
          <Panel title="Account history"><Table caption="Account history" head={['Date', 'What', 'Amount', 'Receipt']} empty="Nothing yet." rows={a.entries.map((e: any) => [fmtDate(e.createdAt), <>{e.description}{e.reversed && ' (reversed)'}</>, `${['PAYMENT', 'DISCOUNT'].includes(e.kind) ? '-' : ''}${money(e.amount)}`, e.receipt && <a key="r" href={`/api/finance/receipts/${e.receipt.id}`}>{e.receipt.number}</a>])} /></Panel>
        </>
      )}</Load>
    </Page>
  );
}

export function HowToPay({ to }: { to: any }) {
  if (!to.account) return <p className="note wait">The payment account is not set yet. Ask the accounts office before you send money.</p>;
  return (
    <ol className="numbered">
      <li><span>On the phone with your MTN MoMo or Airtel Money, press <strong className="code">{to.code}</strong></span></li>
      <li><span>Send the money to the {to.bank} account <strong className="code">{to.account}</strong> <Copy text={to.account} what="account number" /></span></li>
      <li><span>Check that the name shown is <strong>{to.payee}</strong>. Stop if it is another name.</span></li>
      <li><span>As the reference, write your {to.firstPayment ? 'application number' : 'student ID'} <strong className="code">{to.reference}</strong> <Copy text={to.reference} what="reference" /></span></li>
    </ol>
  );
}

/** What the student sent. A personal session has its own fixed amount. */
export function PayForm({ amount, sessionId, done }: { amount?: number; sessionId?: string; done: () => Promise<void> }) {
  return (
    <Form button="Send payment details" done="Sent. We will tell you when it is confirmed." initial={{ channel: 'EKASH', paidAt: today() }} fields={[
      ...(amount ? [] : [{ name: 'amount', label: 'Amount in RWF', type: 'number' as const, min: 1, step: '1' }]), { name: 'channel', label: 'Paid by', type: 'select', options: [['EKASH', 'eKash, from MoMo or Airtel Money'], ['BANK', 'At the bank']] },
      { name: 'reference', label: 'Transaction reference', hint: 'From the message you received after paying.' }, { name: 'paidAt', label: 'Date you paid', type: 'date', max: today() },
      { name: 'file', label: 'Screenshot or proof', type: 'file', required: false, accept: 'application/pdf,image/png,image/jpeg' },
    ]} run={async (v) => {
      const f = new FormData();
      f.append('amount', String(amount ?? v.amount));
      if (sessionId) f.append('sessionId', sessionId);
      for (const k of ['channel', 'reference', 'paidAt']) f.append(k, String(v[k]));
      if (v.file) f.append('file', v.file);
      await api('POST', '/finance/claims', f);
      await done();
    }} />
  );
}

function Copy({ text, what }: { text: string; what: string }) {
  return <button type="button" className="btn quiet !min-h-9 !px-3 !py-0" aria-label={`Copy the ${what}`} onClick={() => navigator.clipboard.writeText(text).then(() => notify('Copied'), () => notify('Copying did not work. Write it down instead.', true))}>Copy</button>;
}

// ── Library ──

const length = (s: number) => (s < 60 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`);
export function VideoCard({ m, where = false }: { m: any; where?: boolean }) {
  const total = m.published?.durationSeconds ?? 0;
  const seen = m.progress?.completedAt ? 1 : total ? Math.min(1, (m.progress?.seconds ?? 0) / total) : 0;
  return (
    <article className="video">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <div className="shot">{m.poster && <img src={m.poster} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}<b />{total > 0 && <small>{length(total)}</small>}{seen > 0 && <progress value={seen} max={1} aria-label={`${Math.round(seen * 100)}% of ${m.title} watched`} />}</div>
      <div><Link href={`/portal/library/${m.id}`}><strong>{m.title}</strong></Link><p>{where ? `${m.subject.name}, chapter ${m.chapter.number}: ${m.chapter.title}` : m.objective}</p>{m.progress?.completedAt ? <Tag is="COMPLETED">Finished</Tag> : m.progress?.seconds ? <Tag>Continue</Tag> : null}</div>
    </article>
  );
}
const PaperList = ({ items }: { items: any[] }) => (
  <ul className="list">{items.map((r) => <li key={r.id}><div><Link href={`/portal/library/${r.id}`}><strong>{r.title}</strong></Link><p className="soft">{word(r.kind)}. {r.objective}</p></div>{r.progress?.completedAt ? <Tag is="COMPLETED">Finished</Tag> : r.progress?.seconds ? <Tag>Started</Tag> : null}</li>)}</ul>
);

export function Library() {
  const q = useGet<any[]>('/library');
  const [subject, setSubject] = useState('');
  return (
    <Page title="Lessons" intro="Watch the video of a chapter first. Its notes and materials are right under it.">
      <Load q={q} empty="No lesson is published for your subjects yet. We will tell you when one arrives.">{(rows) => {
        const subjects = [...new Map(rows.map((r) => [r.subject.id, r.subject.name])).entries()] as [string, string][];
        const shown = rows.filter((r) => !subject || r.subject.id === subject);
        const chapters = [...new Map(shown.map((r) => [r.chapter.id, r])).values()];
        return (
          <>
            <Tabs label="Subject" items={[['', 'All subjects'], ...subjects]} value={subject} onChange={setSubject} />
            {chapters.map((c) => (
              <Panel key={c.chapter.id} title={`${c.subject.name}, chapter ${c.chapter.number}: ${c.chapter.title}`}>
                <Chapter items={shown.filter((r) => r.chapter.id === c.chapter.id)} />
              </Panel>
            ))}
          </>
        );
      }}</Load>
    </Page>
  );
}

function Chapter({ items }: { items: any[] }) {
  const videos = items.filter((r) => r.kind === 'VIDEO');
  const papers = items.filter((r) => r.kind !== 'VIDEO');
  return (
    <>
      {videos.length > 0 ? <div className="videos">{videos.map((v) => <VideoCard key={v.id} m={v} />)}</div> : <p className="soft">The video of this chapter is not published yet.</p>}
      {papers.length > 0 && <><h3>Notes and materials</h3><PaperList items={papers} /></>}
    </>
  );
}

export function Lesson({ id }: { id: string }) {
  const list = useGet<any[]>('/library');
  const open = useGet(`/library/${id}/open`);
  const item = list.data?.find((m) => m.id === id);
  const others = list.data?.filter((m) => item && m.chapter.id === item.chapter.id && m.id !== id) ?? [];
  const papers = others.filter((m) => m.kind !== 'VIDEO');
  const videos = others.filter((m) => m.kind === 'VIDEO');
  const onTime = (seconds: number) => void api('POST', `/library/${id}/progress`, { seconds }).catch(() => {});
  const finish = !item?.progress?.completedAt && <button className="btn" onClick={async () => { await api('POST', `/library/${id}/progress`, { done: true }); await list.reload(); notify('Marked as finished'); }}>I have finished this</button>;
  return (
    <Page title={item?.title ?? 'Lesson'} intro={item?.objective} actions={<Link className="btn quiet" href="/portal/library">All lessons</Link>}>
      <Load q={open}>{(o) => o.youtubeId
        // The player starts once we know where the student stopped.
        ? <div className="stack">{(item || list.error) && <YouTube id={o.youtubeId} title={item?.title ?? 'Video lesson'} start={item?.progress?.seconds ?? 0} onTime={onTime} />}<div className="row">{finish}</div></div>
        : o.kind === 'VIDEO' ? <Player url={o.url} start={item?.progress?.seconds ?? 0} ready={!!item} onTime={onTime} />
        : <><iframe className="viewer" src={o.url} title={item?.title ?? 'Lesson file'} /><div className="row"><a className="btn quiet" href={o.url} target="_blank" rel="noreferrer">Open in a new tab</a>{o.downloadable && <a className="btn quiet" href={`${o.url}?download=1`}>Download</a>}{finish}</div></>}
      </Load>
      {item?.description && <p className="max-w-prose whitespace-pre-wrap">{item.description}</p>}
      {papers.length > 0 && <Panel title={item.kind === 'VIDEO' ? 'Notes and materials for this video' : 'More notes of this chapter'}><PaperList items={papers} /></Panel>}
      {videos.length > 0 && <Panel title={item.kind === 'VIDEO' ? 'More videos of this chapter' : 'Video of this chapter'}><div className="videos">{videos.map((v) => <VideoCard key={v.id} m={v} />)}</div></Panel>}
    </Page>
  );
}

export function Player({ url, start = 0, ready = true, onTime }: { url: string; start?: number; ready?: boolean; onTime?: (seconds: number) => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState('');
  const report = useRef(onTime);
  report.current = onTime;
  useEffect(() => {
    const v = ref.current;
    if (!v || !ready) return;
    let stop = () => {};
    let gone = false;
    void import('hls.js').then(({ default: Hls }) => {
      if (gone) return;
      if (Hls.isSupported()) {
        const hls = new Hls({ startPosition: start, capLevelToPlayerSize: true, abrEwmaDefaultEstimate: 300_000 });
        hls.on(Hls.Events.ERROR, (_, d) => {
          if (!d.fatal) return;
          if (d.type === Hls.ErrorTypes.NETWORK_ERROR && d.response?.code !== 403) { setError('The connection dropped. The video continues when it returns.'); setTimeout(() => hls.startLoad(), 4000); }
          else setError('This video stopped. Reload the page to continue.');
        });
        hls.on(Hls.Events.FRAG_LOADED, () => setError(''));
        hls.loadSource(url);
        hls.attachMedia(v);
        stop = () => hls.destroy();
      } else v.src = url; // Safari plays this format by itself
    });
    const send = () => { if (v.currentTime > 5) report.current?.(Math.floor(v.currentTime)); };
    const timer = setInterval(() => { if (!v.paused) send(); }, 30_000);
    v.addEventListener('pause', send);
    v.addEventListener('ended', send);
    return () => { gone = true; send(); clearInterval(timer); v.removeEventListener('pause', send); v.removeEventListener('ended', send); stop(); };
  }, [url, ready, start]);
  return <div className="stack"><video ref={ref} controls controlsList="nodownload" playsInline preload="metadata" onContextMenu={(e) => e.preventDefault()} />{error && <p className="note wait" role="status">{error}</p>}</div>;
}

// ── Tests ──

const NEXT: Record<string, string> = { PASSED: 'You have passed.', AWAITING_GRADING: 'A teacher is marking your answers.', AWAITING_RELEASE: 'Your result will appear when it is released.', REMEDIAL: 'You have used all your attempts. Speak to your teacher about repeating this part.', CLOSED: 'This test is closed.' };

export function Tests() {
  const q = useGet<any[]>('/my/assessments');
  const router = useRouter();
  return (
    <Page title="Tests and exams">
      <Load q={q} empty="Your teachers have not published a test yet.">{(rows) => rows.map((a) => (
        <Panel key={a.id} title={a.title} actions={a.openAttempt ? <Link className="btn hot" href={`/portal/exam/${a.openAttempt}`}>Continue</Link> : a.canStart && (
          <Act kind="" label={a.attempts.length ? 'Try again' : 'Start'} confirm={`You have ${a.durationMinutes} minutes. The time continues if you close the page. ${a.cameraRequired ? 'This exam uses your camera. Your browser checks the picture on your own device, and no picture is sent or stored. By starting, you agree to this. If you cannot use a camera, go back and ask your teacher for another arrangement.' : ''}`}
            run={async () => { const r = await api('POST', `/my/assessments/${a.id}/start`, { cameraConsent: a.cameraRequired }); router.push(`/portal/exam/${r.attemptId}`); }} />
        )}>
          <p className="soft">{a.subject.name}, {word(a.kind).toLowerCase()}. {a.questions} questions, {a.durationMinutes} minutes, pass mark {a.passMark}%. Open {fmtDateTime(a.opensAt)} to {fmtDateTime(a.closesAt)}.</p>
          {a.attempts.length > 0 && (
            <>
              {a.latest !== null && <Facts items={[['Latest result', `${a.latest}%`], ['Best result', `${a.best}%`]]} />}
              <ul className="list">{a.attempts.map((t: any) => <li key={t.id}><span>Attempt {t.number}, {fmtDateTime(t.submittedAt)}</span><span className="row">{t.percentage !== undefined && t.percentage !== null && <strong>{t.percentage}%</strong>}<Tag is={t.status}>{t.passed === true ? 'Passed' : t.passed === false && t.status === 'GRADED' ? 'Not passed' : t.status === 'SUBMITTED' ? 'Sent' : undefined}</Tag><Link href={`/portal/tests/${t.id}`}>See attempt {t.number}</Link></span></li>)}</ul>
              <p>{a.next.state === 'MAY_ATTEMPT' ? (a.canStart ? `You can try ${a.next.attemptsLeft} more ${a.next.attemptsLeft === 1 ? 'time' : 'times'}.` : '') : NEXT[a.next.state]}</p>
            </>
          )}
        </Panel>
      ))}</Load>
    </Page>
  );
}

export function answerText(q: any, value: any): string {
  if (value === null || value === undefined || value === '') return 'No answer';
  const name = (list: any[], id: any) => list?.find((c) => c.id === id)?.text ?? String(id);
  if (q.type === 'MULTIPLE_CHOICE') return name(q.options.choices, value);
  if (q.type === 'TRUE_FALSE') return value ? 'True' : 'False';
  if (q.type === 'MULTI_SELECT') return value.map((v: any) => name(q.options.choices, v)).join(', ') || 'No answer';
  if (q.type === 'FILL_BLANKS') return value.map((v: any) => (Array.isArray(v) ? v[0] : v) || '…').join(', ');
  if (q.type === 'MATCHING') return Object.entries(value).map(([l, r]) => `${name(q.options.left, l)} = ${name(q.options.right, r)}`).join('; ');
  return String(value);
}
export const keyValue = (q: any, key: any) => ({ SHORT_ANSWER: key.accepted?.[0], FILL_BLANKS: key.blanks, MATCHING: key.pairs, NUMERICAL: key.value } as any)[q.type] ?? key.correct;

export function Result({ id }: { id: string }) {
  const q = useGet(`/my/assessments/attempts/${id}/result`);
  return (
    <Page title={q.data?.title ?? 'Result'} actions={<Link className="btn quiet" href="/portal/tests">All tests</Link>}>
      <Load q={q}>{(r) => r.message ? <p className="note wait">{r.message}</p> : (
        <>
          <Panel>
            {r.percentage === null ? <p>A teacher is marking your written answers. Marks so far: {r.marks} of {r.maxMarks}.</p> : <><p className="big-number">{r.percentage}%</p><p>{r.marks} of {r.maxMarks} marks. The pass mark is {r.passMark}%. {r.passed ? 'You passed.' : 'You did not pass this time.'}</p></>}
            {r.number > 1 && r.best !== null && <Facts items={[['Latest result', `${r.latest}%`], ['Best result', `${r.best}%`]]} />}
            {r.feedback && <p className="note">{r.feedback}</p>}
            <p>{r.next.state === 'MAY_ATTEMPT' ? `You can try ${r.next.attemptsLeft} more ${r.next.attemptsLeft === 1 ? 'time' : 'times'}.` : !['PASSED', 'AWAITING_GRADING'].includes(r.next.state) && NEXT[r.next.state]}</p>
          </Panel>
          {r.weakTopics.length > 0 && <Panel title="Study these before you try again"><ul className="list">{r.weakTopics.map((w: any) => <li key={w.title}><span><strong>{w.title}</strong> <span className="soft">{w.percentage}%</span></span><span className="row">{w.materials.length ? w.materials.map((m: any) => <Link key={m.id} href={`/portal/library/${m.id}`}>{m.title}</Link>) : <span className="soft">Ask your teacher for notes on this topic.</span>}</span></li>)}</ul></Panel>}
          <Panel title="Your answers"><ol className="list">{r.questions.map((x: any, i: number) => (
            <li key={x.id}><div className="max-w-prose"><p className="whitespace-pre-wrap">{i + 1}. {x.prompt}</p><p>Your answer: <strong className="whitespace-pre-wrap">{answerText(x, x.answer)}</strong></p>{x.key && x.type !== 'ESSAY' && !x.correct && <p>Correct answer: <strong>{answerText(x, keyValue(x, x.key))}</strong></p>}{x.explanation && <p className="soft">{x.explanation}</p>}{x.comment && <p className="note">{x.comment}</p>}</div><Tag is={x.marks === null ? 'PENDING' : x.correct ? 'ACTIVE' : undefined}>{x.marks === null ? 'Being marked' : `${x.marks} of ${x.maxMarks}`}</Tag></li>
          ))}</ol></Panel>
        </>
      )}</Load>
    </Page>
  );
}

export function MyReports() {
  const q = useGet<any[]>('/reports/mine');
  const a = useGet('/schedule/attendance/mine');
  return (
    <Page title="My reports" actions={<Link className="btn quiet" href="/portal/weekly">Weekly report</Link>}>
      <ReportSoFar />
      <Panel title="Signed reports"><Load q={q}>{(rows) => <Table caption="Reports" head={['Report', 'Term', 'Signed', '']} empty="Your first report appears here after your head teacher signs it." rows={rows.map((r) => [r.kind === 'MIDTERM' ? 'Midterm' : 'End of term', `${r.term.number}, ${r.term.year.name}`, fmtDate(r.approvedAt), <a key="d" className="btn quiet" href={`/api/reports/${r.id}/pdf`}>Download PDF</a>])} />}</Load></Panel>
      <Panel title="Attendance"><Load q={a}>{(d) => <><div className="row">{Object.entries(d.counts).map(([k, n]) => <Tag key={k} is={k}>{word(k)}: {String(n)}</Tag>)}</div><Table caption="Attendance" head={['Class', 'When', 'Status', 'Reason']} empty="No class is recorded yet." rows={d.lessons.map((l: any) => [l.subject, fmtDateTime(l.startsAt), <Tag key="s" is={l.status} />, l.reason])} /></>}</Load></Panel>
    </Page>
  );
}
export { addDays };
