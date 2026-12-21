'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { addDays, api, clock, fmtDate, fmtDateTime, fmtDay, fmtTime, minutes, today, useGet, word } from '@/lib/api';
import { Act, Facts, Form, Load, notify, Page, Panel, Pop, Table, Tag } from '../ui';
import { useMe } from './shell';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const kigaliDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kigali' }).format(new Date(iso));
const monday = (d: string) => addDays(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7));

// ── Timetable ──

export function Timetable() {
  const { me } = useMe();
  const manage = me.permissions.includes('timetable.manage');
  const [from, setFrom] = useState(monday(today()));
  const [classId, setClassId] = useState('');
  const q = useGet(`/schedule?from=${from}&to=${addDays(from, 6)}${classId ? `&classId=${classId}` : ''}`);
  const classes = useGet<any[]>(manage ? '/classes' : null);
  return (
    <Page title="Timetable" intro={`Week of ${fmtDate(from)}. All times are Kigali time.`} actions={<><button className="btn quiet" onClick={() => setFrom(addDays(from, -7))}>Week before</button><button className="btn quiet" onClick={() => setFrom(monday(today()))}>This week</button><button className="btn quiet" onClick={() => setFrom(addDays(from, 7))}>Week after</button></>}>
      {manage && <div className="row"><select aria-label="Class" className="!w-64" value={classId} onChange={(e) => setClassId(e.target.value)}><option value="">All classes</option>{classes.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select><AddLesson classes={classes.data ?? []} reload={q.reload} /><AddEvent reload={q.reload} /><AddRoom /></div>}
      <Load q={q}>{(d) => (
        <>
          {d.events.length > 0 && <Panel title="Dates this week"><ul className="list">{d.events.map((e: any) => <li key={e.id}><span><strong>{e.title}</strong>, {word(e.kind).toLowerCase()}</span><span className="row">{fmtDate(e.startsAt)}{kigaliDay(e.startsAt) !== kigaliDay(e.endsAt) && ` to ${fmtDate(e.endsAt)}`}{me.permissions.includes('calendar.manage') && <Act label="Remove" confirm={`Remove ${e.title}?`} run={async () => { await api('DELETE', `/schedule/events/${e.id}`); await q.reload(); }} />}</span></li>)}</ul></Panel>}
          {d.lessons.length + d.sessions.length === 0 && <p className="empty">No class is planned this week.</p>}
          <div className="week">{Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((day) => {
            const list = d.lessons.filter((l: any) => kigaliDay(l.startsAt) === day);
            const personal = d.sessions.filter((s: any) => kigaliDay(s.startsAt) === day);
            return list.length + personal.length > 0 && <Panel key={day} title={fmtDay(`${day}T10:00:00Z`)}>{list.map((l: any) => <LessonCard key={l.id} l={l} manage={manage} reload={q.reload} />)}
              {personal.map((s: any) => <article key={s.id} className="lesson own"><h3>{s.subject.name}</h3><p>{fmtTime(s.startsAt)} to {fmtTime(s.endsAt)}, online</p><p className="soft">Personal session with {me.role === 'TEACHER' ? s.student : s.teacher}</p>{s.status === 'ADMITTED' && <div className="row"><Link href={`/portal/session/${s.id}`}>Go to the session</Link></div>}</article>)}</Panel>;
          })}</div>
        </>
      )}</Load>
      {me.role === 'TEACHER' && <Availability />}
    </Page>
  );
}

function LessonCard({ l, manage, reload }: { l: any; manage: boolean; reload: () => Promise<void> }) {
  const { me } = useMe();
  const open = !['CANCELLED'].includes(l.status) && !l.meeting?.endedAt && new Date(l.endsAt).getTime() + 1_800_000 > Date.now();
  return (
    <article className={`lesson ${l.status === 'CANCELLED' ? 'off' : ''}`}>
      <h3>{l.subject.name}</h3>
      <p>{fmtTime(l.startsAt)} to {fmtTime(l.endsAt)}, {l.online ? 'online' : l.room?.name}</p>
      <p className="soft">{me.role === 'TEACHER' ? l.class.name : me.role === 'STUDENT' ? l.teacher : `${l.class.name}, ${l.teacher}`}</p>
      {l.status === 'CANCELLED' && <p className="bad">Cancelled: {l.cancelNote}</p>}
      <div className="row">
        {l.online && open && ['TEACHER', 'STUDENT', 'HEAD_OF_SCHOOL'].includes(me.role) && <Link href={`/portal/live/${l.id}`}>Go to class</Link>}
        {me.permissions.includes('attendance.view') && l.status !== 'CANCELLED' && new Date(l.startsAt) < new Date() && <Link href={`/portal/register/${l.id}`}>{l.status === 'HELD' ? 'See attendance' : 'Take attendance'}</Link>}
        {manage && l.status === 'SCHEDULED' && new Date(l.startsAt) > new Date() && <>
          <Pop kind="quiet" label="Move" title={`Move ${l.subject.name}`}>{(close) => <Form button="Move class" done="Moved. Everyone was told." initial={{ date: kigaliDay(l.startsAt), start: fmtTime(l.startsAt), end: fmtTime(l.endsAt) }} fields={[{ name: 'date', label: 'Date', type: 'date', min: today() }, { name: 'start', label: 'Starts', type: 'time' }, { name: 'end', label: 'Ends', type: 'time' }]} run={async (v) => { await api('POST', `/schedule/lessons/${l.id}/move`, { date: v.date, start: minutes(v.start), end: minutes(v.end) }); await reload(); close(); }} />}</Pop>
          <Act label="Cancel" ask="Reason, as students will read it" run={async (note) => { await api('POST', `/schedule/lessons/${l.id}/cancel`, { note }); await reload(); }} done="Cancelled. Everyone was told." />
        </>}
      </div>
    </article>
  );
}

function AddLesson({ classes, reload }: { classes: any[]; reload: () => Promise<void> }) {
  const rooms = useGet<any[]>('/schedule/rooms');
  return <Pop label="Add a weekly class">{(close) => (
    <Form button="Add to timetable" initial={{ from: today() }} fields={[
      { name: 'assignment', label: 'Class, subject and teacher', type: 'select', wide: true, options: classes.flatMap((c) => c.assignments.map((a: any) => [`${c.id}:${a.subject.id}:${a.teacher.id}`, `${c.name}, ${a.subject.name}, ${a.teacher.fullName}`])) as [string, string][] },
      { name: 'from', label: 'First date', type: 'date', min: today() }, { name: 'to', label: 'Repeat every week until', type: 'date', min: today(), hint: 'Use the same date for one class only.' }, { name: 'start', label: 'Starts', type: 'time' }, { name: 'end', label: 'Ends', type: 'time' },
      { name: 'online', label: 'This class is online', type: 'checkbox' }, { name: 'roomId', label: 'Room, if not online', type: 'select', required: false, options: (rooms.data ?? []).map((r) => [r.id, `${r.name} (${r.capacity} places)`]) },
    ]} run={async ({ assignment, start, end, roomId, ...v }) => {
      const [classId, subjectId, teacherId] = assignment.split(':');
      const r = await api('POST', '/schedule/lessons', { ...v, classId, subjectId, teacherId, roomId: v.online ? null : (roomId ?? null), start: minutes(start), end: minutes(end) });
      await reload();
      close();
      notify(`${r.created} classes added${r.skippedHolidays.length ? `, ${r.skippedHolidays.length} holidays skipped` : ''}`);
    }} />
  )}</Pop>;
}
const AddEvent = ({ reload }: { reload: () => Promise<void> }) => <Pop kind="quiet" label="Add a date">{(close) => <Form button="Add date" fields={[{ name: 'title', label: 'Title' }, { name: 'kind', label: 'Type', type: 'select', options: ['HOLIDAY', 'EXAM', 'PAYMENT', 'MEETING', 'OTHER'].map((k) => [k, word(k)]) }, { name: 'startsOn', label: 'From', type: 'date' }, { name: 'endsOn', label: 'To', type: 'date' }]} run={async (v) => { await api('POST', '/schedule/events', v); await reload(); close(); }} />}</Pop>;
function AddRoom() {
  const { me } = useMe();
  const schools = useGet<any[]>(me.school ? null : '/admin/schools');
  return <Pop kind="quiet" label="Add a room">{(close) => <Form button="Add room" done="Room added" fields={[...(me.school ? [] : [{ name: 'schoolId', label: 'School', type: 'select' as const, options: (schools.data ?? []).map((s) => [s.id, s.name] as [string, string]) }]), { name: 'name', label: 'Name' }, { name: 'capacity', label: 'Places', type: 'number', min: 1 }]} run={async (v) => { await api('POST', '/schedule/rooms', v); close(); }} />}</Pop>;
}

function Availability() {
  const q = useGet<any[]>('/schedule/availability');
  const save = async (periods: any[]) => { await api('PUT', '/schedule/availability', { periods: periods.map(({ day, startMin, endMin }) => ({ day, startMin, endMin })) }); await q.reload(); };
  return (
    <Panel title="When you can teach"><p className="soft">The head teacher can place your classes only at these times, and students book personal sessions in them.</p>
      <Load q={q}>{(rows) => <>
        <Table caption="Availability" head={['Day', 'From', 'To', '']} empty="Add the times you can teach." rows={rows.map((p) => [DAYS[p.day - 1], clock(p.startMin), clock(p.endMin), <Act key="r" label={`Remove ${DAYS[p.day - 1]}`} run={() => save(rows.filter((x) => x !== p))} />])} />
        <Form button="Add time" done="Saved" fields={[{ name: 'day', label: 'Day', type: 'select', options: DAYS.map((d, i) => [String(i + 1), d]) }, { name: 'start', label: 'From', type: 'time' }, { name: 'end', label: 'To', type: 'time' }]} run={(v) => save([...rows, { day: Number(v.day), startMin: minutes(v.start), endMin: minutes(v.end) }])} />
      </>}</Load>
    </Panel>
  );
}

// ── Live class and attendance ──

export function Live({ id }: { id: string }) {
  const { me } = useMe();
  const [room, setRoom] = useState<{ url: string; title: string; visitId: string | null } | null>(null);
  const [ended, setEnded] = useState(false);
  useEffect(() => {
    if (!room?.visitId || ended) return;
    const ping = () => void api('POST', `/schedule/visits/${room.visitId}`, {}).catch(() => {});
    const t = setInterval(ping, 60_000);
    return () => { clearInterval(t); ping(); };
  }, [room, ended]);
  return (
    <Page title={room?.title ?? 'Live class'} actions={<Link className="btn quiet" href="/portal/timetable">Timetable</Link>}>
      {ended ? <p className="note good">The class has ended.</p> : !room ? (
        <Panel><p>{me.role === 'TEACHER' ? 'Open the class when you are ready. Students can join after that.' : 'You can join 15 minutes before the start, once the teacher opens the class.'}</p><p className="soft">The class opens on a separate video page. You choose there if your camera and microphone are on.</p>
          <Act kind="" label={me.role === 'TEACHER' ? 'Open the class' : 'Join the class'} run={async () => setRoom(await api('POST', `/schedule/lessons/${id}/join`, {}))} /></Panel>
      ) : (
        <Panel><p>Your room is ready. {me.role === 'STUDENT' && 'Keep this page open while you are in class, so your attendance time is right.'}</p>
          <div className="row"><a className="btn hot" href={room.url} target="_blank" rel="noreferrer">Open the video room</a>{me.role === 'TEACHER' && <Act label="End the class" confirm="Students can no longer join." run={async () => { await api('POST', `/schedule/lessons/${id}/end`, {}); setEnded(true); }} />}</div></Panel>
      )}
      {ended && me.role === 'TEACHER' && <Link className="btn justify-self-start" href={`/portal/register/${id}`}>Take attendance</Link>}
    </Page>
  );
}

export function Register({ id }: { id: string }) {
  const { me } = useMe();
  const q = useGet(`/schedule/lessons/${id}/register`);
  const [marks, setMarks] = useState<Record<string, { status: string; reason: string }>>({});
  useEffect(() => { if (q.data) setMarks(Object.fromEntries(q.data.students.map((s: any) => [s.id, { status: s.status ?? (q.data.lesson.online && q.data.meeting ? (s.firstJoined ? 'PRESENT' : 'ABSENT') : 'PRESENT'), reason: s.reason ?? '' }]))); }, [q.data]);
  const edit = me.permissions.includes('attendance.record');
  return (
    <Page title="Attendance" intro={q.data && `${q.data.lesson.subject}, ${q.data.lesson.class}, ${fmtDateTime(q.data.lesson.startsAt)}`} actions={<Link className="btn quiet" href="/portal/timetable">Timetable</Link>}>
      <Load q={q}>{(d) => (
        <Panel actions={edit && d.students.length > 0 && <Act kind="" label="Save attendance" done="Attendance saved" run={async () => { await api('PUT', `/schedule/lessons/${id}/register`, { marks: Object.entries(marks).map(([studentId, m]) => ({ studentId, status: m.status, ...(m.reason ? { reason: m.reason } : {}) })) }); await q.reload(); }} />}>
          {d.lesson.online && <p className="soft">The minutes online come from the LearnHub class page. Check them before you save.</p>}
          <Table caption="Attendance" head={['Student', 'Number', ...(d.lesson.online ? ['Joined', 'Minutes'] : []), 'Status', 'Reason']} empty="This class has no student yet." rows={d.students.map((s: any) => [
            s.name, s.registrationNumber, ...(d.lesson.online ? [s.firstJoined ? fmtTime(s.firstJoined) : 'Did not join', s.minutesOnline] : []),
            edit ? <select key="s" aria-label={`Status of ${s.name}`} className="!w-36" value={marks[s.id]?.status ?? ''} onChange={(e) => setMarks({ ...marks, [s.id]: { reason: marks[s.id]?.reason ?? '', status: e.target.value } })}>{['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'].map((x) => <option key={x} value={x}>{word(x)}</option>)}</select> : <Tag key="s" is={s.status} />,
            edit ? <input key="r" aria-label={`Reason for ${s.name}`} maxLength={300} value={marks[s.id]?.reason ?? ''} onChange={(e) => setMarks({ ...marks, [s.id]: { status: marks[s.id]?.status ?? 'PRESENT', reason: e.target.value } })} /> : s.reason,
          ])} />
        </Panel>
      )}</Load>
    </Page>
  );
}

// ── Classes ──

export function Classes() {
  const { me } = useMe();
  const q = useGet<any[]>('/classes');
  const teachers = useGet<any[]>('/classes/teachers');
  const catalogue = useGet('/catalogue');
  const schools = useGet<any[]>(me.school ? null : '/admin/schools');
  return (
    <Page title="Classes and teachers" actions={<Pop label="Add a class">{(close) => <Form button="Add class" initial={{ capacity: 40 }} fields={[
      ...(me.school ? [] : [{ name: 'schoolId', label: 'School', type: 'select' as const, options: (schools.data ?? []).map((s) => [s.id, s.name] as [string, string]) }]),
      { name: 'combinationId', label: 'Course', type: 'select', options: (catalogue.data?.combinations ?? []).filter((c: any) => c.open).map((c: any) => [c.id, `${c.code}: ${c.name}`]) }, { name: 'name', label: 'Class name' },
      { name: 'programme', label: 'Study', type: 'select', options: ['DAY', 'ONLINE', 'WEEKEND', 'EVENING', 'HOME_OUTREACH'].map((p) => [p, word(p)]) }, { name: 'capacity', label: 'Places', type: 'number', min: 1 },
    ]} run={async (v) => { await api('POST', '/classes', v); await q.reload(); close(); }} />}</Pop>}>
      <Load q={q} empty="Add your first class.">{(rows) => rows.map((c) => (
        <Panel key={c.id} title={c.name} actions={<Pop kind="quiet" label="Give a teacher" title={`Teacher for ${c.name}`}>{(close) => <Form button="Save" fields={[
          { name: 'subjectId', label: 'Subject', type: 'select', options: (catalogue.data?.combinations.find((x: any) => x.id === c.combination.id)?.subjects ?? []).map((s: any) => [s.subject.id, s.subject.name]) }, { name: 'teacherId', label: 'Teacher', type: 'select', options: (teachers.data ?? []).filter((t) => t.schoolId === c.school.id).map((t) => [t.id, t.fullName]) },
        ]} run={async (v) => { await api('POST', `/classes/${c.id}/teachers`, v); await q.reload(); close(); }} />}</Pop>}>
          <p className="soft">{c.combination.code}, {word(c.programme).toLowerCase()}, {c._count.students} of {c.capacity} places used. {!me.school && c.school.name}</p>
          <Table caption={`Teachers of ${c.name}`} head={['Subject', 'Teacher', '']} empty="No teacher yet." rows={c.assignments.map((a: any) => [a.subject.name, a.teacher.fullName, <Act key="r" label="Remove" confirm={`${a.teacher.fullName} no longer teaches ${a.subject.name} in ${c.name}. Planned classes stay on the timetable.`} run={async () => { await api('POST', `/classes/assignments/${a.id}/remove`, {}); await q.reload(); }} />])} />
        </Panel>
      ))}</Load>
      <Panel title="Teachers"><Load q={teachers}>{(rows) => <Table caption="Teachers" head={['Name', 'Teaches', 'Available']} empty="Ask the Main Administrator to add teachers." rows={rows.map((t) => [t.fullName, t.assignments.map((a: any) => `${a.subject.name} (${a.class.name})`).join(', ') || 'No class yet', t.availability.map((p: any) => `${DAYS[p.day - 1]!.slice(0, 3)} ${clock(p.startMin)} to ${clock(p.endMin)}`).join(', ') || 'Not given'])} />}</Load></Panel>
    </Page>
  );
}

// ── Reports ──

export function Reports() {
  const { me } = useMe();
  const q = useGet<any[]>('/reports');
  const classes = useGet<any[]>('/classes');
  const catalogue = useGet('/catalogue');
  const terms = catalogue.data?.years.find((y: any) => y.current)?.terms ?? [];
  const waiting = q.data?.filter((r) => r.status === 'SUBMITTED') ?? [];
  const signer = me.role === 'HEAD_OF_SCHOOL';
  return (
    <Page title="Academic reports" intro="Reports are built from recorded marks and attendance. Students see a report only after the head teacher signs it.">
      <Panel title="Prepare reports for a class"><Form button="Prepare reports" initial={{ kind: 'MIDTERM' }} fields={[{ name: 'classId', label: 'Class', type: 'select', options: (classes.data ?? []).map((c) => [c.id, c.name]) }, { name: 'termId', label: 'Term', type: 'select', options: terms.map((t: any) => [t.id, `Term ${t.number}`]) }, { name: 'kind', label: 'Report', type: 'select', options: [['MIDTERM', 'Midterm'], ['END_OF_TERM', 'End of term']] }]}
        run={async (v) => { const r = await api('POST', '/reports/prepare', v); await q.reload(); notify(`${r.prepared} reports prepared${r.alreadyApproved ? `, ${r.alreadyApproved} already signed` : ''}`); }} /></Panel>
      <Panel title="Reports" actions={signer && waiting.length > 0 && <Act kind="" label={`Sign all ${waiting.length}`} confirm="Read them first. Signed reports go to students and can no longer change." run={async () => { await api('POST', '/reports/approve', { ids: waiting.map((r) => r.id) }); await q.reload(); }} done="Signed and sent" />}>
        <Load q={q}>{(rows) => <Table caption="Reports" head={['Student', 'Class', 'Report', 'Average', 'Status', '']} empty="No report prepared yet." rows={rows.map((r) => [r.student.user.fullName, r.student.class?.name, `${r.kind === 'MIDTERM' ? 'Midterm' : 'End of term'}, term ${r.term.number}`, r.data.average === null ? 'Not complete' : `${r.data.average}%`, <Tag key="s" is={r.status}>{r.status === 'APPROVED' ? 'Signed' : 'Not signed'}</Tag>,
          <div key="a" className="row"><a href={`/api/reports/${r.id}/pdf`}>PDF</a>{r.status !== 'APPROVED' && <>
            <Pop kind="quiet" label="Comment" title={`Comments for ${r.student.user.fullName}`}>{(close) => <><Facts items={r.data.subjects.map((s: any) => [s.name, s.percentage === null ? 'No total' : `${s.percentage}%`])} /><Form button="Save comments" initial={{ headComment: r.headComment, ...Object.fromEntries(r.data.subjects.map((s: any) => [`s:${s.name}`, s.remark])) }} fields={[...r.data.subjects.map((s: any) => ({ name: `s:${s.name}`, label: `${s.name}: remark`, required: false })), { name: 'headComment', label: 'Head teacher’s comment', type: 'textarea', required: false }]}
              run={async ({ headComment, ...v }) => { await api('PATCH', `/reports/${r.id}`, { ...(headComment ? { headComment } : {}), remarks: Object.fromEntries(r.data.subjects.map((s: any) => [s.name, v[`s:${s.name}`] ?? ''])) }); await q.reload(); close(); }} /></>}</Pop>
            {signer && <Act label="Sign" confirm={`The report goes to ${r.student.user.fullName} and can no longer change.`} run={async () => { await api('POST', '/reports/approve', { ids: [r.id] }); await q.reload(); }} />}</>}</div>])} />}</Load>
        {!signer && <p className="soft">Only the head teacher of the school can sign.</p>}
      </Panel>
    </Page>
  );
}
