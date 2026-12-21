'use client';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { api, ApiError, fmtDate, fmtDateTime, upload, useGet, word } from '@/lib/api';
import { Act, Facts, type Field, Form, Load, notify, Page, Panel, Pop, Table, Tabs, Tag } from '../ui';
import { YouTube } from '../youtube';
import { useMe } from './shell';
import { answerText, keyValue, Player } from './student';

const KINDS = ['VIDEO', 'PRESENTATION', 'NOTES', 'TEXTBOOK', 'EXERCISE', 'REVISION', 'EXAM_PREP', 'OTHER'];

/** The subjects this teacher was given, with their chapters. The Main Administrator gets every subject. */
function useSubjects() {
  const all = useMe().me.role === 'MAIN_ADMIN';
  const classes = useGet<any[]>('/classes');
  const catalogue = useGet('/catalogue');
  const ids = new Set(classes.data?.flatMap((c) => c.assignments.map((a: any) => a.subject.id)));
  return { classes: classes.data ?? [], subjects: (catalogue.data?.subjects ?? []).filter((s: any) => all || ids.has(s.id)) as any[], terms: (catalogue.data?.years.find((y: any) => y.current)?.terms ?? []) as any[], ready: !!classes.data && !!catalogue.data, reload: catalogue.reload };
}

// ── Materials ──

export function Materials() {
  const { me } = useMe();
  const [adding, setAdding] = useState('');
  if (me.role === 'MAIN_ADMIN') {
    const view = <Tabs label="View" value={adding} onChange={setAdding} items={[['', 'Approve lessons'], ['1', 'Add lessons']]} />;
    return adding ? <Chapters view={view} /> : <Approvals view={view} />;
  }
  return me.permissions.includes('content.create') && !me.permissions.includes('content.approve') ? <Chapters /> : <Approvals />;
}

/** The writing board of a teacher or the Main Administrator: each chapter holds its video first, then its notes and materials. */
function Chapters({ view }: { view?: React.ReactNode }) {
  const { me } = useMe();
  const { subjects, ready, reload } = useSubjects();
  const [chosen, setSubject] = useState('');
  const subject = subjects.find((s) => s.id === chosen) ?? subjects[0];
  const q = useGet<any[]>(subject ? `/content?subject=${subject.id}` : null);
  const reviewer = me.permissions.includes('content.approve');
  return (
    <Page title="Videos and materials" intro="For each chapter, add the video first, then its notes and other materials. Students see them after a head teacher approves them."
      actions={subject && <Pop kind="quiet" label="Add a chapter" title={`Add a chapter to ${subject.name}`}>{(close) => <Form button="Add chapter" done="Chapter added" fields={[{ name: 'title', label: 'Title of the chapter', wide: true }]} run={async (v) => { await api('POST', '/content/chapters', { subjectId: subject.id, title: v.title }); await reload(); close(); }} />}</Pop>}>
      {view}
      {!ready ? <p className="loading" role="status">Loading…</p> : !subject ? <p className="empty">The head teacher has not given you a subject yet.</p> : (
        <>
          {view ? <label className="field max-w-prose">Subject<select value={subject.id} onChange={(e) => setSubject(e.target.value)}>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
            : <Tabs label="Subject" value={subject.id} onChange={setSubject} items={subjects.map((s) => [s.id, s.name])} />}
          <Load q={q}>{(rows) => subject.chapters.length === 0 ? <p className="empty">Add the first chapter of {subject.name}.</p> : subject.chapters.map((c: any) => {
            const mine = rows.filter((m) => m.chapterId === c.id);
            const videos = mine.filter((m) => m.kind === 'VIDEO');
            const papers = mine.filter((m) => m.kind !== 'VIDEO');
            return (
              <section key={c.id} className="chapter" aria-label={`Chapter ${c.number}`}>
                <header><h2>Chapter {c.number}: {c.title}</h2><div className="row"><NewMaterial subject={subject} chapter={c} video done={q.reload} /><NewMaterial subject={subject} chapter={c} done={q.reload} /></div></header>
                <h3>Video lesson</h3>
                {videos.length ? videos.map((m) => <MaterialCard key={m.id} m={m} author reviewer={reviewer} reload={q.reload} />) : <p className="empty">No video yet. Students look for it first.</p>}
                <h3>Notes and materials</h3>
                {papers.length ? papers.map((m) => <MaterialCard key={m.id} m={m} author reviewer={reviewer} reload={q.reload} />) : <p className="empty">No notes yet.</p>}
              </section>
            );
          })}</Load>
        </>
      )}
    </Page>
  );
}

function Approvals({ view }: { view?: React.ReactNode }) {
  const { me } = useMe();
  const author = me.permissions.includes('content.create');
  const reviewer = me.permissions.includes('content.approve');
  const [waiting, setWaiting] = useState(reviewer ? '1' : '');
  const q = useGet<any[]>(`/content${waiting ? '?waiting=1' : ''}`);
  return (
    <Page title="Videos and materials" intro="Open each file before you decide. Students see a lesson as soon as you approve it.">
      {view}
      <Tabs label="Show" value={waiting} onChange={setWaiting} items={[['1', 'Waiting for approval'], ['', 'All materials']]} />
      <Load q={q} empty={waiting ? 'Nothing is waiting for approval.' : 'No material yet.'}>{(rows) => rows.map((m) => <MaterialCard key={m.id} m={m} author={author} reviewer={reviewer} reload={q.reload} />)}</Load>
    </Page>
  );
}

const TUBE: Field[] = [
  { name: 'link', label: 'Address of the video on YouTube', wide: true, hint: 'Copy it from the Share button, for example https://youtu.be/… On YouTube, set the video to Unlisted, so that it does not appear in searches. Anyone who has the address can still watch it.' },
  { name: 'minutes', label: 'Length in minutes', type: 'number', min: 0.1, step: 'any' },
];
const addTube = (id: string, v: any) => api('POST', `/content/${id}/youtube`, { link: v.link, minutes: v.minutes });

function NewMaterial({ subject, chapter, video = false, done }: { subject: any; chapter: any; video?: boolean; done: () => Promise<void> }) {
  const site = useGet(video ? '/public/site' : null);
  const [picked, setWay] = useState('');
  const way = video ? picked || site.data?.settings['video.first_choice'] || 'YOUTUBE' : 'UPLOAD';
  const tube = way === 'YOUTUBE';
  // The lesson is made once, even when the address of its video needs a correction.
  const made = useRef<any>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const admin = useMe().me.role === 'MAIN_ADMIN';
  const schools = useGet<any[]>(admin ? '/admin/schools' : null);
  return (
    <Pop kind={video ? '' : 'quiet'} label={video ? 'Add video' : 'Add notes or materials'} title={`${video ? 'Add a video' : 'Add notes or materials'} to chapter ${chapter.number}: ${chapter.title}`}>{(close) => (
      <>
        {video && <><Tabs label="Where the video is" value={way} onChange={setWay} items={[['YOUTUBE', 'From YouTube'], ['UPLOAD', 'Upload the file']]} /><p className="soft max-w-prose">{tube ? 'The video stays on YouTube and plays inside LearnHub. It uses none of our storage, so it suits most lessons.' : 'LearnHub keeps the video, and only our students can open it. It uses storage, so keep this for lessons that must stay private.'}</p></>}
        <Form key={way} button={tube ? 'Add video' : video ? 'Upload video' : 'Upload file'} fields={[
          ...(video ? [] : [{ name: 'kind', label: 'Type', type: 'select' as const, options: KINDS.filter((k) => k !== 'VIDEO').map((k) => [k, word(k)] as [string, string]) }]),
          ...(admin ? [{ name: 'schoolId', label: 'For which students?', type: 'select' as const, wide: true, options: (schools.data ?? []).map((s) => [s.id, s.kind === 'OWN' ? `${s.name}, and every partner school` : `${s.name} only`] as [string, string]) }] : []),
          { name: 'title', label: 'Title', wide: video }, { name: 'objective', label: 'What will students be able to do after it?', type: 'textarea' },
          ...(tube ? TUBE : [{ name: 'file', label: video ? 'Video file' : 'File', type: 'file' as const, accept: video ? 'video/mp4,video/webm' : '.pdf,.docx,.pptx', hint: video ? 'MP4 or WebM.' : 'PDF, Word or PowerPoint.', wide: true }]),
          { name: 'description', label: 'More about it', type: 'textarea', required: false },
          ...(video ? [] : [{ name: 'downloadable', label: 'Students may download it', type: 'checkbox' as const, wide: true }]),
        ]} run={async ({ file, link, minutes, ...v }) => {
          made.current ??= await api('POST', '/content', { ...v, kind: video ? 'VIDEO' : v.kind, subjectId: subject.id, chapterId: chapter.id });
          if (tube) {
            await addTube(made.current.id, { link, minutes });
            made.current = null;
            notify('Added. Send it for approval when you are ready.');
            await done();
            return close();
          }
          setPercent(0);
          try {
            await upload(`/content/${made.current.id}/versions`, file, setPercent);
            notify('Uploaded. Send it for approval when you are ready.');
          } catch (e) {
            // The entry exists, so the teacher can try the file again from its card.
            notify(`The file was not uploaded: ${(e as Error).message} Try again with “Upload file” on its card.`, true);
          } finally { setPercent(null); made.current = null; }
          await done();
          close();
        }} />
        {percent !== null && <p role="status" className="row pt-3"><progress value={percent} max={100} aria-label="Upload" />{percent < 100 ? `Uploading ${percent}%` : 'Saving the file…'}</p>}
      </>
    )}</Pop>
  );
}

function MaterialCard({ m, author: writes, reviewer, reload }: { m: any; author: boolean; reviewer: boolean; reload: () => Promise<void> }) {
  const own = m.authorId === useMe().me.id;
  const author = writes && own;
  const [percent, setPercent] = useState<number | null>(null);
  const [preview, setPreview] = useState<{ kind: string; url: string | null; youtubeId?: string; mime?: string; state?: string } | null>(null);
  const last = m.versions[0];
  const send = async (exceptionReason?: string) => { await api('POST', `/content/${m.id}/submit`, exceptionReason ? { exceptionReason } : {}); await reload(); notify('Sent for approval'); };
  const review = async (body: object) => { await api('POST', `/content/versions/${last.id}/review`, body); await reload(); };
  return (
    <Panel title={m.title} actions={<>{m.publishedId && <Tag is="ACTIVE">{m.archived ? 'Hidden' : 'Published'}</Tag>}{last && last.id !== m.publishedId && <Tag is={last.status}>{last.status === 'DRAFT' ? 'Not sent yet' : undefined}</Tag>}</>}>
      <p className="soft">{m.subject.name}, chapter {m.chapter.number}: {m.chapter.title}. {word(m.kind)}{reviewer ? ` by ${m.author}` : ''}.</p>
      <p>{m.objective}</p>
      {last?.rejectionReason && last.status === 'REJECTED' && <p className="note bad">To correct: {last.rejectionReason}</p>}
      {last?.exceptionReason && <p className="note wait">The teacher asks for an exception on length: {last.exceptionReason}</p>}
      {last && <p className="soft">File {last.version}: {last.youtubeId ? `${last.fileName} on YouTube` : `${last.fileName}, ${(last.size / 1048576).toFixed(1)} MB`}{last.durationSeconds ? `, ${(last.durationSeconds / 60).toFixed(1)} minutes` : ''}, {fmtDate(last.createdAt)}. {['QUEUED', 'PROCESSING'].includes(last.videoState) && 'The video is being prepared for slow connections.'}{last.videoState === 'FAILED' && `The video could not be prepared: ${last.videoError}`}</p>}
      <div className="row">
        {last && <button type="button" className="btn quiet" onClick={async () => { try { setPreview(preview ? null : await api('GET', `/content/versions/${last.id}/preview`)); } catch (e) { notify((e as Error).message, true); } }}>{preview ? 'Close file' : 'Open file'}</button>}
        {author && last?.status !== 'SUBMITTED' && (
          <label className="btn quiet cursor-pointer">{percent !== null ? `Uploading ${percent}%` : last ? 'Upload a new file' : 'Upload file'}<input type="file" className="sr-only" disabled={percent !== null} accept={m.kind === 'VIDEO' ? 'video/mp4,video/webm' : '.pdf,.docx,.pptx'} onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            setPercent(0);
            try { await upload(`/content/${m.id}/versions`, file, setPercent); await reload(); notify('File uploaded. Send it for approval when you are ready.'); } catch (err) { notify((err as Error).message, true); } finally { setPercent(null); }
          }} /></label>
        )}
        {author && m.kind === 'VIDEO' && last?.status !== 'SUBMITTED' && <Pop kind="quiet" label="Use a YouTube video" title={`YouTube video for ${m.title}`}>{(close) => <Form button="Use this video" done="Added. Send it for approval when you are ready." fields={TUBE} run={async (v) => { await addTube(m.id, v); await reload(); close(); }} />}</Pop>}
        {author && last?.status === 'DRAFT' && <Submit send={send} />}
        {own && reviewer && last?.status === 'SUBMITTED' && <p className="soft">Another person, such as the head teacher, must approve your own lesson.</p>}
        {reviewer && !own && last?.status === 'SUBMITTED' && <><Act kind="" label="Approve and publish" confirm="Students of this subject see it at once." run={() => review({ decision: 'APPROVE' })} done="Published" /><Act kind="danger" label="Send back" ask="What should the teacher correct?" run={(reason) => review({ decision: 'REJECT', reason })} done="Sent back to the teacher" /></>}
        {reviewer && m.publishedId && <Act label={m.archived ? 'Show to students' : 'Hide from students'} run={async () => { await api('PATCH', `/content/${m.id}`, { archived: !m.archived }); await reload(); }} />}
      </div>
      {preview && (preview.youtubeId ? <YouTube id={preview.youtubeId} title={m.title} /> : preview.kind === 'VIDEO' ? (preview.url ? <Player url={preview.url} /> : <p className="note wait">The video is not ready yet. Try again in a few minutes.</p>)
        : preview.mime === 'application/pdf' ? <iframe className="viewer" src={preview.url!} title={m.title} /> : <a href={preview.url!}>Download to open in Word or PowerPoint</a>)}
      {m.versions.length > 1 && <details><summary>Earlier files</summary><ul className="list">{m.versions.slice(1).map((v: any) => <li key={v.id}><span>File {v.version}: {v.fileName}</span><span className="row">{fmtDate(v.createdAt)}<Tag is={v.status} /></span></li>)}</ul></details>}
    </Panel>
  );
}

function Submit({ send }: { send: (reason?: string) => Promise<void> }) {
  const [why, setWhy] = useState('');
  if (why) return <Act kind="" label="Ask for an exception" confirm={why} ask="Reason" run={send} />;
  return <Act kind="" label="Send for approval" run={async () => { try { await send(); } catch (e) { if (e instanceof ApiError && e.code === 'NEEDS_EXCEPTION') setWhy(e.message); throw e; } }} />;
}

// ── Questions ──

const TYPES: [string, string][] = [['MULTIPLE_CHOICE', 'One correct choice'], ['MULTI_SELECT', 'Several correct choices'], ['TRUE_FALSE', 'True or false'], ['SHORT_ANSWER', 'Short answer'], ['FILL_BLANKS', 'Fill in the blanks'], ['MATCHING', 'Matching'], ['NUMERICAL', 'Number'], ['ESSAY', 'Essay, marked by you']];
const typeName = (t: string) => TYPES.find(([k]) => k === t)?.[1] ?? t;
const letter = (i: number) => 'abcdefghij'[i]!;
const lines = (s: unknown) => String(s ?? '').split('\n').map((x) => x.trim()).filter(Boolean);

export function Questions() {
  const q = useGet<any[]>('/assessments/questions');
  const { subjects } = useSubjects();
  const chapters = subjects.flatMap((s) => s.chapters.map((c: any) => [c.id, `${s.name}, ${c.number}: ${c.title}`] as [string, string]));
  return (
    <Page title="Question bank" intro="Only you see these questions. Students never receive the answers with the exam." actions={<><Pop label="Write a question">{(close) => <QuestionForm chapters={chapters} done={async () => { await q.reload(); close(); }} />}</Pop><Pop kind="quiet" label="Import questions">{(close) => <Import subjects={subjects} done={async () => { await q.reload(); close(); }} />}</Pop></>}>
      <Panel><Load q={q}>{(rows) => <Table caption="Questions" head={['Question', 'Type', 'Chapter', 'Answer']} empty="Write your first question, or import a list." rows={rows.map((x) => [
        <span key="p" className="line-clamp-3 max-w-prose whitespace-pre-wrap">{x.prompt}</span>, typeName(x.type), `${x.chapter.subject.name}, ${x.chapter.number}`, x.type === 'ESSAY' ? 'You mark it' : answerText(x, keyValue(x, x.key?.key ?? {})),
      ])} />}</Load></Panel>
    </Page>
  );
}

function QuestionForm({ chapters, done }: { chapters: [string, string][]; done: () => Promise<void> }) {
  const [type, setType] = useState('MULTIPLE_CHOICE');
  const [rows, setRows] = useState([{ a: '', b: '', ok: true }, { a: '', b: '', ok: false }, { a: '', b: '', ok: false }, { a: '', b: '', ok: false }]);
  const set = (i: number, patch: object) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : type === 'MULTIPLE_CHOICE' && 'ok' in patch ? { ...r, ok: false } : r)));
  const choice = type === 'MULTIPLE_CHOICE' || type === 'MULTI_SELECT';
  const body = (v: any) => {
    const used = rows.map((r, i) => ({ ...r, id: letter(i) })).filter((r) => r.a.trim());
    const choices = used.map((r) => ({ id: r.id, text: r.a.trim() }));
    const right = used.filter((r) => r.ok).map((r) => r.id);
    if (choice && !right.length) throw new Error('Mark the correct answer');
    switch (type) {
      case 'MULTIPLE_CHOICE': return { options: { choices }, key: { correct: right[0] } };
      case 'MULTI_SELECT': return { options: { choices }, key: { correct: right, partialCredit: v.partial } };
      case 'TRUE_FALSE': return { options: {}, key: { correct: v.truth === 'true' } };
      case 'SHORT_ANSWER': return { options: {}, key: { accepted: lines(v.accepted) } };
      case 'FILL_BLANKS': { const blanks = lines(v.blanks).map((l) => l.split(';').map((x) => x.trim()).filter(Boolean)); return { options: { count: blanks.length }, key: { blanks } }; }
      case 'MATCHING': return { options: { left: choices, right: used.map((r) => ({ id: r.id, text: r.b.trim() })) }, key: { pairs: Object.fromEntries(used.map((r) => [r.id, r.id])) } };
      case 'NUMERICAL': return { options: v.unit ? { unit: v.unit } : {}, key: { value: v.value, tolerance: v.tolerance ?? 0 } };
      default: return { options: {}, key: {} };
    }
  };
  return (
    <div className="stack">
      <div className="field"><label htmlFor="qtype">Type of question</label><select id="qtype" value={type} onChange={(e) => setType(e.target.value)}>{TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <Form key={type} button="Save question" fields={[
        { name: 'chapterId', label: 'Chapter', type: 'select', options: chapters, wide: true },
        { name: 'prompt', label: 'Question', type: 'textarea', hint: type === 'FILL_BLANKS' ? 'Write ___ where each blank goes.' : undefined },
        ...(type === 'TRUE_FALSE' ? [{ name: 'truth', label: 'The statement is', type: 'select' as const, options: [['true', 'True'], ['false', 'False']] as [string, string][] }] : []),
        ...(type === 'SHORT_ANSWER' ? [{ name: 'accepted', label: 'Accepted answers, one on each line', type: 'textarea' as const, hint: 'Capital letters and extra spaces do not matter.' }] : []),
        ...(type === 'FILL_BLANKS' ? [{ name: 'blanks', label: 'Answers, one line for each blank', type: 'textarea' as const, hint: 'Separate accepted spellings with a semicolon.' }] : []),
        ...(type === 'NUMERICAL' ? [{ name: 'value', label: 'Correct number', type: 'number' as const, step: 'any' }, { name: 'tolerance', label: 'Accept this much above or below', type: 'number' as const, step: 'any', min: 0, required: false }, { name: 'unit', label: 'Unit', required: false }] : []),
        ...(type === 'MULTI_SELECT' ? [{ name: 'partial', label: 'Give part of the marks for part of the answer', type: 'checkbox' as const, wide: true }] : []),
        { name: 'explanation', label: 'Explanation shown after the exam', type: 'textarea', required: false },
      ]} run={async ({ truth: _a, accepted: _b, blanks: _c, value: _d, tolerance: _e, unit: _f, partial: _g, ...v }) => {
        await api('POST', '/assessments/questions', { questions: [{ ...v, type, ...body({ truth: _a, accepted: _b, blanks: _c, value: _d, tolerance: _e, unit: _f, partial: _g }) }] });
        notify('Question saved');
        await done();
      }}>
        {(choice || type === 'MATCHING') && (
          <fieldset className="wide stack"><legend className="mb-2 font-semibold">{choice ? 'Choices. Mark what is correct.' : 'Pairs. Students see the right side mixed.'}</legend>
            {rows.map((r, i) => (
              <div key={i} className="flex items-center gap-3">
                {choice && <input type={type === 'MULTIPLE_CHOICE' ? 'radio' : 'checkbox'} name="right" checked={r.ok} onChange={(e) => set(i, { ok: e.target.checked })} aria-label={`Choice ${i + 1} is correct`} />}
                <input aria-label={choice ? `Choice ${i + 1}` : `Left ${i + 1}`} value={r.a} onChange={(e) => set(i, { a: e.target.value })} />
                {!choice && <input aria-label={`Right ${i + 1}`} value={r.b} onChange={(e) => set(i, { b: e.target.value })} />}
              </div>
            ))}
            {rows.length < 10 && <button type="button" className="btn quiet justify-self-start" onClick={() => setRows([...rows, { a: '', b: '', ok: false }])}>Add a line</button>}
          </fieldset>
        )}
      </Form>
    </div>
  );
}

/** Reads a spreadsheet saved as CSV, with quoted cells. */
export function readCsv(text: string): string[][] {
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  const sep = (text.split('\n')[0] ?? '').includes(';') && !(text.split('\n')[0] ?? '').includes(',') ? ';' : ',';
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === sep) { rows.at(-1)!.push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1)!.push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); }
    else cell += c;
  }
  rows.at(-1)!.push(cell);
  return rows.filter((r) => r.some((x) => x.trim()));
}
const TEMPLATE = 'subject code,chapter number,type,question,choice a,choice b,choice c,choice d,answer,explanation\r\nMATH001,1,choice,What is 2 + 3?,4,5,6,7,b,Add the two numbers\r\nMATH001,1,true or false,Zero is an even number,,,,,true,\r\nMATH001,1,short,Name the longest side of a right triangle,,,,,hypotenuse,\r\nMATH001,1,number,What is 12 / 5?,,,,,2.4,\r\nMATH001,1,essay,Explain why the square root of 2 is irrational,,,,,,\r\n';

function Import({ subjects, done }: { subjects: any[]; done: () => Promise<void> }) {
  return (
    <div className="stack">
      <p>Fill in the template in Excel, save it as CSV, then choose it here. Either every question is added, or none.</p>
      <a className="btn quiet justify-self-start" download="learnhub-questions.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`}>Download the template</a>
      <Form button="Import questions" fields={[{ name: 'file', label: 'CSV file', type: 'file', accept: '.csv,text/csv' }]} run={async ({ file }) => {
        const rows = readCsv((await (file as File).text()).replace(/^\uFEFF/, '')).slice(1);
        const questions = rows.map((r, i) => {
          const [code, number, kind, prompt, a, b, c, d, answer, explanation] = r.map((x) => x.trim());
          const bad = (m: string) => new Error(`Line ${i + 2}: ${m}`);
          const subject = subjects.find((s) => s.code === code?.toUpperCase());
          if (!subject) throw bad(`you do not teach a subject with the code ${code}`);
          const chapter = subject.chapters.find((x: any) => x.number === Number(number));
          if (!chapter) throw bad(`${subject.name} has no chapter ${number}`);
          const base = { chapterId: chapter.id, prompt, ...(explanation ? { explanation } : {}) };
          const given = answer ?? '';
          switch (kind?.toLowerCase()) {
            case 'choice': return { ...base, type: 'MULTIPLE_CHOICE', options: { choices: [a, b, c, d].flatMap((t, j) => (t ? [{ id: letter(j), text: t }] : [])) }, key: { correct: given.toLowerCase() } };
            case 'true or false': if (!/^(true|false)$/i.test(given)) throw bad('the answer must be true or false'); return { ...base, type: 'TRUE_FALSE', options: {}, key: { correct: /^true$/i.test(given) } };
            case 'short': return { ...base, type: 'SHORT_ANSWER', options: {}, key: { accepted: given.split(';').map((x) => x.trim()).filter(Boolean) } };
            case 'number': if (given === '' || Number.isNaN(Number(given))) throw bad('the answer must be a number'); return { ...base, type: 'NUMERICAL', options: {}, key: { value: Number(given), tolerance: 0 } };
            case 'essay': return { ...base, type: 'ESSAY', options: {}, key: {} };
            default: throw bad(`"${kind}" is not a type. Use choice, true or false, short, number or essay`);
          }
        });
        if (!questions.length) throw new Error('The file has no questions');
        const r = await api('POST', '/assessments/questions', { questions });
        notify(`${r.ids.length} questions added`);
        await done();
      }} />
    </div>
  );
}

// ── Tests ──

const KIND_LIST = ['QUIZ', 'CHAPTER_TEST', 'ASSIGNMENT', 'MIDTERM', 'END_OF_TERM', 'REVISION', 'MOCK_NATIONAL'];

export function AssessmentList() {
  const { me } = useMe();
  const q = useGet<any[]>('/assessments');
  return (
    <Page title="Tests and marks" actions={me.permissions.includes('assessments.create') && <Link className="btn" href="/portal/assessments/new">Create a test</Link>}>
      <Panel><Load q={q}>{(rows) => <Table caption="Tests" head={['Title', 'Class', 'Subject', 'Type', 'Open', 'Attempts', 'Status']} empty="No test yet." rows={rows.map((a) => [<Link key="t" href={`/portal/assessments/${a.id}`}>{a.title}</Link>, a.class.name, a.subject.name, word(a.kind), `${fmtDateTime(a.opensAt)} to ${fmtDateTime(a.closesAt)}`, a._count.attempts, <Tag key="s" is={a.published ? 'ACTIVE' : undefined}>{a.published ? 'Published' : 'Not published'}</Tag>])} />}</Load></Panel>
    </Page>
  );
}

export function NewAssessment() {
  const { classes, subjects, terms, ready } = useSubjects();
  const questions = useGet<any[]>('/assessments/questions');
  const [pair, setPair] = useState('');
  const [marks, setMarks] = useState<Record<string, number>>({});
  const [classId, subjectId] = pair.split(':');
  const list = (questions.data ?? []).filter((x) => x.chapter.subject.id === subjectId);
  const chosen = list.filter((x) => marks[x.id] !== undefined);
  return (
    <Page title="Create a test" actions={<Link className="btn quiet" href="/portal/assessments">All tests</Link>}>
      {ready && <>
        <Panel title="Class and questions">
          <div className="field max-w-md"><label htmlFor="pair">Class and subject</label><select id="pair" value={pair} onChange={(e) => { setPair(e.target.value); setMarks({}); }}><option value="" disabled>Choose</option>{classes.flatMap((c) => c.assignments.map((a: any) => <option key={a.id} value={`${c.id}:${a.subject.id}`}>{c.name}, {a.subject.name}</option>))}</select></div>
          {pair && <Table caption="Questions" head={['Use', 'Question', 'Type', 'Marks']} empty="You have no question for this subject. Write some in the question bank first." rows={list.map((x) => [
            <input key="c" type="checkbox" aria-label={`Use: ${x.prompt.slice(0, 80)}`} checked={marks[x.id] !== undefined} onChange={(e) => { const { [x.id]: _, ...rest } = marks; setMarks(e.target.checked ? { ...marks, [x.id]: 1 } : rest); }} />,
            <span key="p" className="line-clamp-2">{x.prompt}</span>, typeName(x.type),
            marks[x.id] !== undefined && <input key="m" type="number" min="0.5" max="200" step="0.5" aria-label="Marks" className="!w-24" value={marks[x.id]} onChange={(e) => setMarks({ ...marks, [x.id]: Number(e.target.value) })} />,
          ])} />}
          {pair && <p>{chosen.length} questions, {chosen.reduce((n, x) => n + marks[x.id]!, 0)} marks.</p>}
        </Panel>
        <Panel title="Rules">
          <Form button="Create test" initial={{ durationMinutes: 60, passMark: 50, extraAttempts: 3, release: 'IMMEDIATE', kind: 'QUIZ', termId: terms.find((t) => new Date(t.endsOn) >= new Date())?.id }} fields={[
            { name: 'title', label: 'Title', wide: true }, { name: 'kind', label: 'Type', type: 'select', options: KIND_LIST.map((k) => [k, word(k)]) }, { name: 'termId', label: 'Term', type: 'select', options: terms.map((t) => [t.id, `Term ${t.number}`]) },
            { name: 'chapterId', label: 'Chapter', type: 'select', required: false, options: (subjects.find((s) => s.id === subjectId)?.chapters ?? []).map((c: any) => [c.id, `${c.number}: ${c.title}`]) },
            { name: 'durationMinutes', label: 'Minutes allowed', type: 'number', min: 1 }, { name: 'opensAt', label: 'Opens (Kigali time)', type: 'datetime-local' }, { name: 'closesAt', label: 'Closes (Kigali time)', type: 'datetime-local' },
            { name: 'passMark', label: 'Pass mark, %', type: 'number', min: 0, max: 100 }, { name: 'extraAttempts', label: 'More attempts after the first', type: 'number', min: 0, max: 10 }, { name: 'wrongPenalty', label: 'Marks lost for a wrong answer', type: 'number', min: 0, max: 10, step: '0.25', required: false },
            { name: 'release', label: 'Students see their result', type: 'select', options: [['IMMEDIATE', 'As soon as it is marked'], ['AFTER_CLOSE', 'After the test closes'], ['MANUAL', 'When I release it']] },
            { name: 'instructions', label: 'Instructions', type: 'textarea', required: false },
            { name: 'shuffleQuestions', label: 'Mix the order of questions', type: 'checkbox' }, { name: 'shuffleOptions', label: 'Mix the order of choices', type: 'checkbox' }, { name: 'showAnswers', label: 'Show correct answers at the end', type: 'checkbox' }, { name: 'cameraRequired', label: 'Use the camera. Agree on another arrangement with students who cannot.', type: 'checkbox' },
          ]} run={async ({ chapterId, ...v }) => {
            if (!chosen.length) throw new Error('Choose the class and at least one question');
            const a = await api('POST', '/assessments', { ...v, chapterId: chapterId ?? null, classId, subjectId, opensAt: `${v.opensAt}:00+02:00`, closesAt: `${v.closesAt}:00+02:00`, questions: chosen.map((x) => ({ questionId: x.id, marks: marks[x.id] })) });
            location.href = `/portal/assessments/${a.id}`;
          }} />
        </Panel>
      </>}
    </Page>
  );
}

export function AssessmentDetail({ id }: { id: string }) {
  const { me } = useMe();
  const q = useGet(`/assessments/${id}/attempts`);
  const owner = me.permissions.includes('assessments.create');
  const act = async (what: string) => { await api('POST', `/assessments/${id}/${what}`, {}); await q.reload(); };
  return (
    <Page title={q.data?.assessment.title ?? 'Test'} actions={<Link className="btn quiet" href="/portal/assessments">All tests</Link>}>
      <Load q={q}>{({ assessment: a, attempts }) => (
        <>
          <Panel title="About this test" actions={owner && <>{!a.published && <Act kind="" label="Publish" confirm="Students of the class are told at once. You cannot change the questions after this." run={() => act('publish')} done="Published" />}{a.published && a.release === 'MANUAL' && !a.released && <Act kind="" label="Release results" confirm="Every marked student sees the result." run={() => act('release')} done="Released" />}</>}>
            <Facts items={[['Status', a.published ? 'Published' : 'Not published'], ['Open', `${fmtDateTime(a.opensAt)} to ${fmtDateTime(a.closesAt)}`], ['Time', `${a.durationMinutes} minutes`], ['Pass mark', `${a.passMark}%`], ['More attempts', a.extraAttempts], ['Camera', a.cameraRequired ? 'Yes' : 'No']]} />
          </Panel>
          <Panel title="Attempts"><Table caption="Attempts" head={['Student', 'Number', 'Attempt', 'Sent', 'Marks', 'Result', 'Status', '']} empty="No student has started yet." rows={attempts.map((t: any) => [t.student.user.fullName, t.student.registrationNumber, t.number, fmtDateTime(t.submittedAt), t.marks === null ? '' : `${t.marks} of ${t.maxMarks}`, t.percentage === null ? '' : `${t.percentage}%`, <Tag key="s" is={t.status} />, t.status !== 'IN_PROGRESS' && <Link key="o" href={`/portal/marking/${t.id}`}>{t.status === 'PENDING_GRADING' && owner ? 'Mark' : 'Open'}</Link>])} /></Panel>
        </>
      )}</Load>
    </Page>
  );
}

export function Marking({ id }: { id: string }) {
  const { me } = useMe();
  const q = useGet(`/assessments/attempts/${id}`);
  const teacher = me.permissions.includes('assessments.create');
  return (
    <Page title={q.data ? `${q.data.student.user.fullName}, ${q.data.assessment.title}` : 'Attempt'} actions={q.data && <Link className="btn quiet" href={`/portal/assessments/${q.data.assessmentId}`}>All attempts</Link>}>
      <Load q={q}>{(t) => {
        const answers = new Map<string, any>(t.answers.map((a: any) => [a.questionId, a]));
        const open = teacher && ['PENDING_GRADING', 'GRADED'].includes(t.status);
        const essays = t.assessment.questions.filter((x: any) => x.question.type === 'ESSAY');
        return (
          <>
            <Panel><Facts items={[['Attempt', t.number], ['Sent', fmtDateTime(t.submittedAt)], ['Marks', t.marks === null ? 'Not complete' : `${t.marks} of ${t.maxMarks}`], ['Result', t.percentage === null ? 'Waiting for marks' : `${t.percentage}%`], ['Status', word(t.status)]]} /></Panel>
            <Panel title="Answers"><ol className="list">{t.assessment.questions.map((x: any, i: number) => {
              const a = answers.get(x.questionId);
              return <li key={x.questionId}><div className="max-w-prose stack !gap-1"><p className="whitespace-pre-wrap font-semibold">{i + 1}. {x.question.prompt}</p><p className="whitespace-pre-wrap">{answerText(x.question, a?.value)}</p>{x.question.type !== 'ESSAY' && x.question.key && <p className="soft">Correct: {answerText(x.question, keyValue(x.question, x.question.key.key))}</p>}</div>
                <div className="row"><Tag is={a?.marks === null || a?.marks === undefined ? 'PENDING' : undefined}>{a?.marks ?? 'Not marked'} of {x.marks}</Tag>
                  {me.permissions.includes('results.override') && <Pop kind="quiet" label="Correct marks">{(close) => <Form button="Correct marks" fields={[{ name: 'marks', label: `Marks out of ${x.marks}`, type: 'number', min: 0, max: x.marks, step: '0.25' }, { name: 'reason', label: 'Reason, kept in the change history', type: 'textarea' }]} run={async (v) => { await api('POST', `/assessments/attempts/${id}/override`, { ...v, questionId: x.questionId }); await q.reload(); close(); }} />}</Pop>}</div></li>;
            })}</ol></Panel>
            {open && <Panel title={essays.length ? 'Mark the written answers' : 'Feedback'}><Form button="Save marks" done="Saved" initial={{ feedback: t.feedback, ...Object.fromEntries(essays.flatMap((x: any) => [[`m${x.questionId}`, answers.get(x.questionId)?.marks], [`c${x.questionId}`, answers.get(x.questionId)?.comment]])) }}
              fields={[...essays.flatMap((x: any) => [{ name: `m${x.questionId}`, label: `Question ${t.assessment.questions.indexOf(x) + 1}: marks out of ${x.marks}`, type: 'number' as const, min: 0, max: x.marks, step: '0.25', required: false }, { name: `c${x.questionId}`, label: `Question ${t.assessment.questions.indexOf(x) + 1}: comment`, required: false }]), { name: 'feedback', label: 'Feedback on the whole test', type: 'textarea', required: false }]}
              run={async (v) => { await api('PUT', `/assessments/attempts/${id}/grades`, { ...(v.feedback ? { feedback: v.feedback } : {}), grades: essays.filter((x: any) => v[`m${x.questionId}`] !== undefined).map((x: any) => ({ questionId: x.questionId, marks: v[`m${x.questionId}`], ...(v[`c${x.questionId}`] ? { comment: v[`c${x.questionId}`] } : {}) })) }); await q.reload(); }} /></Panel>}
          </>
        );
      }}</Load>
    </Page>
  );
}

export function ExamReviews() {
  const q = useGet<any[]>('/assessments/integrity/queue');
  return (
    <Page title="Exam reviews" intro="The camera only raises a question. Speak to the student and the teacher before you decide. Technical problems never count against a student.">
      <Load q={q} empty="No exam is waiting for review.">{(rows) => rows.map((t) => <Review key={t.id} t={t} reload={q.reload} />)}</Load>
    </Page>
  );
}
function Review({ t, reload }: { t: any; reload: () => Promise<void> }) {
  const [on, setOn] = useState<string[]>([]);
  const counts = t.integrity.filter((e: any) => e.warned);
  const decide = async (note: string, voidAttempt: boolean) => { await api('POST', `/assessments/integrity/${t.id}/decide`, { confirmed: on, note, voidAttempt }); await reload(); };
  return (
    <Panel title={`${t.student.user.fullName}, ${t.assessment.title}`}>
      <p>{counts.length} signals to check. Mark only what you have confirmed yourself.</p>
      <ul className="list">{t.integrity.map((e: any) => <li key={e.id}><label className="row"><input type="checkbox" disabled={!e.warned} checked={on.includes(e.id)} onChange={(x) => setOn(x.target.checked ? [...on, e.id] : on.filter((i) => i !== e.id))} />{word(e.kind)}{!e.warned && ' (technical, does not count)'}</label><span className="soft">{fmtDateTime(e.at)}</span></li>)}</ul>
      <div className="row"><Act kind="" label="Keep the result" ask="What did you find?" run={(n) => decide(n, false)} done="Result kept" /><Act kind="danger" label="Give zero" ask="Explain the decision. The student reads this." confirm={`You confirmed ${on.length} signals. The result becomes zero.`} run={(n) => decide(n, true)} done="Decision saved" /></div>
    </Panel>
  );
}
