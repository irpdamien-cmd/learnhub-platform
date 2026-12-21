'use client';
import Link from 'next/link';
import { useState } from 'react';
import { api, clock, fmtDateTime, fmtDay, fmtTime, money, useGet } from '@/lib/api';
import { Act, Form, Load, Page, Panel, Pop, Table, Tabs, Tag } from '../ui';
import { useMe } from './shell';
import { HowToPay, PayForm } from './student';

const time = (s: any) => `${fmtDateTime(s.startsAt)} to ${fmtTime(s.endsAt)}`;
const isOpen = (s: any) => s.status === 'REQUESTED' || s.status === 'ADMITTED';
const isPaying = (s: any) => s.status === 'ADMITTED' || s.status === 'HELD';
const Paid = ({ s }: { s: any }) => (!isPaying(s) ? null : s.paid ? <Tag is="PAID">Paid</Tag> : <Tag is="PENDING">{s.waitingClaim ? 'Payment being checked' : 'Not paid yet'}</Tag>);

export function Sessions() {
  const { me } = useMe();
  return me.role === 'STUDENT' ? <StudentSessions /> : me.role === 'TEACHER' ? <TeacherSessions /> : <StaffSessions />;
}

function StudentSessions() {
  const q = useGet('/sessions');
  return (
    <Page title="Personal sessions" intro="Two hours alone with your teacher, live. The teacher confirms the time first. You pay for a session apart from your usual fees." actions={<Pop label="Book a session">{(close) => <Booking done={async () => { await q.reload(); close(); }} />}</Pop>}>
      <Load q={q}>{({ sessions, payFirst }) => sessions.length === 0 ? <p className="empty">You have not booked a session yet.</p> : sessions.map((s: any) => (
        <Panel key={s.id} title={`${s.subject.name} with ${s.teacher}`} actions={<><Paid s={s} /><Tag is={s.status} /></>}>
          <p><strong>{time(s)}</strong></p>
          <p className="soft">{s.topic}</p>
          {s.note && !isOpen(s) && <p className="note">{s.note}</p>}
          {s.status === 'REQUESTED' && <p>Waiting for {s.teacher} to admit you. You pay {money(s.price)} only after that.</p>}
          {s.status === 'ADMITTED' && !s.paid && <p>{s.waitingClaim ? 'The accounts office is checking your payment.' : `Pay ${money(s.due)}${payFirst ? ' before the session, so that it can open' : ''}.`}</p>}
          <div className="row">
            {isPaying(s) && !s.paid && !s.waitingClaim && <Pop label="Pay for it" title={`Pay for ${s.subject.name}`}>{(close) => <Pay s={s} done={async () => { await q.reload(); close(); }} />}</Pop>}
            {s.status === 'ADMITTED' && (s.paid || !payFirst) && <Link className="btn hot" href={`/portal/session/${s.id}`}>Go to the session</Link>}
            {isOpen(s) && !s.openedAt && new Date(s.startsAt) > new Date() && <Act label="Cancel" ask="Why do you cancel?" done="Cancelled" run={async (note) => { await api('POST', `/sessions/${s.id}/cancel`, { note }); await q.reload(); }} />}
          </div>
        </Panel>
      ))}</Load>
    </Page>
  );
}

function Pay({ s, done }: { s: any; done: () => Promise<void> }) {
  const q = useGet('/finance/mine');
  return <Load q={q}>{(a) => <div className="stack"><p>Send exactly <strong>{money(s.due)}</strong>, apart from your fees.</p><HowToPay to={a.payTo} /><PayForm amount={s.due} sessionId={s.id} done={done} /></div>}</Load>;
}

function Booking({ done }: { done: () => Promise<void> }) {
  const q = useGet('/sessions/options');
  const [subjectId, setSubject] = useState('');
  const [teacherId, setTeacher] = useState('');
  const [blocks, setBlocks] = useState(1);
  const [slot, setSlot] = useState('');
  const times = useGet<{ date: string; starts: number[] }[]>(teacherId ? `/sessions/times?teacherId=${teacherId}&blocks=${blocks}` : null);
  const [day, start] = slot.split(':');
  const chosen = times.data?.find((d) => d.date === day);
  return (
    <Load q={q}>{(o) => {
      const teachers = o.subjects.find((s: any) => s.id === subjectId)?.teachers ?? [];
      return o.subjects.length === 0 ? <p className="empty">No teacher of your subjects can be booked yet. Ask your school.</p> : (
        <Form button={`Ask for this session, ${money(o.price * blocks)}`} done="Sent to the teacher. We will tell you the answer." fields={[{ name: 'topic', label: 'What do you want help with?', type: 'textarea' }]} run={async (v) => {
          if (!start) throw new Error('Choose a day and a time');
          await api('POST', '/sessions', { subjectId, teacherId, blocks, date: day, start: Number(start), topic: v.topic });
          await done();
        }}>
          <div className="field"><label htmlFor="b-s">Subject</label><select id="b-s" required value={subjectId} onChange={(e) => { const list = o.subjects.find((s: any) => s.id === e.target.value).teachers; setSubject(e.target.value); setTeacher(list.length === 1 ? list[0].id : ''); setSlot(''); }}><option value="" disabled>Choose</option>{o.subjects.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
          <div className="field"><label htmlFor="b-t">Teacher</label><select id="b-t" required value={teacherId} disabled={!subjectId} onChange={(e) => { setTeacher(e.target.value); setSlot(''); }}><option value="" disabled>Choose</option>{teachers.map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
          <div className="field"><label htmlFor="b-l">How long</label><select id="b-l" value={blocks} onChange={(e) => { setBlocks(Number(e.target.value)); setSlot(''); }}>{Array.from({ length: o.maxBlocks }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n * o.hours} hours, {money(n * o.price)}</option>)}</select></div>
          {teacherId && <div className="wide"><Load q={times} empty="This teacher has no free time in the next three weeks. Try another teacher or a shorter session.">{(days) => (
            <div className="form">
              <div className="field"><label htmlFor="b-d">Day</label><select id="b-d" required value={day ?? ''} onChange={(e) => setSlot(`${e.target.value}:`)}><option value="" disabled>Choose</option>{days.map((d) => <option key={d.date} value={d.date}>{fmtDay(`${d.date}T10:00:00Z`)}</option>)}</select></div>
              <div className="field"><label htmlFor="b-h">Starts at (Kigali time)</label><select id="b-h" required value={start ?? ''} disabled={!chosen} onChange={(e) => setSlot(`${day}:${e.target.value}`)}><option value="" disabled>Choose</option>{chosen?.starts.map((m) => <option key={m} value={m}>{clock(m)}</option>)}</select></div>
            </div>
          )}</Load></div>}
        </Form>
      );
    }}</Load>
  );
}

function TeacherSessions() {
  const q = useGet('/sessions');
  const [show, setShow] = useState('open');
  return (
    <Page title="Personal sessions" intro="Students book these at the times you gave under Timetable. A time is kept for the student as soon as they ask.">
      <Tabs label="Show" value={show} onChange={setShow} items={[['open', 'Waiting and coming'], ['past', 'Finished and cancelled']]} />
      <Load q={q}>{({ sessions, payFirst }) => {
        const list = sessions.filter((s: any) => isOpen(s) === (show === 'open'));
        // Requests come first, then the nearest session.
        if (show === 'open') list.sort((a: any, b: any) => (a.status === 'REQUESTED' ? 0 : 1) - (b.status === 'REQUESTED' ? 0 : 1) || a.startsAt.localeCompare(b.startsAt));
        return list.length === 0 ? <p className="empty">{show === 'open' ? 'No student has booked a session with you.' : 'Nothing here yet.'}</p> : list.map((s: any) => (
          <Panel key={s.id} title={`${s.student.name}, ${s.subject.name}`} actions={<><Paid s={s} /><Tag is={s.status}>{s.status === 'REQUESTED' ? 'Waiting for you' : undefined}</Tag></>}>
            <p><strong>{time(s)}</strong></p>
            <p className="soft">{s.student.registrationNumber}, {s.student.course}</p>
            <p className="max-w-prose whitespace-pre-wrap">{s.topic}</p>
            {s.note && !isOpen(s) && <p className="note">{s.note}</p>}
            <div className="row">
              {s.status === 'REQUESTED' && <><Act kind="" label="Admit" confirm={`You will teach ${s.student.name} on ${time(s)}.`} done="Admitted. The student was told." run={async () => { await api('POST', `/sessions/${s.id}/admit`, {}); await q.reload(); }} /><Act kind="danger" label="Decline" ask="Reason, as the student will read it" done="The student was told" run={async (note) => { await api('POST', `/sessions/${s.id}/decline`, { note }); await q.reload(); }} /></>}
              {s.status === 'ADMITTED' && (s.paid || !payFirst) && <Link className="btn hot" href={`/portal/session/${s.id}`}>Go to the session</Link>}
              {s.status === 'ADMITTED' && !s.openedAt && new Date(s.startsAt) > new Date() && <Act label="Cancel" ask="Reason, as the student will read it" done="Cancelled. The student was told." run={async (note) => { await api('POST', `/sessions/${s.id}/cancel`, { note }); await q.reload(); }} />}
            </div>
          </Panel>
        ));
      }}</Load>
    </Page>
  );
}

function StaffSessions() {
  const { me } = useMe();
  const q = useGet('/sessions');
  const [status, setStatus] = useState('');
  return (
    <Page title="Personal sessions" intro="Every session students book. The teacher admits or declines it, and it is charged apart from the usual fees.">
      <Tabs label="Status" value={status} onChange={setStatus} items={[['', 'All'], ['REQUESTED', 'Waiting for the teacher'], ['ADMITTED', 'Admitted'], ['HELD', 'Held'], ['CANCELLED', 'Cancelled or declined']]} />
      <Panel><Load q={q}>{({ sessions }) => <Table caption="Personal sessions" head={['When', 'Student', 'Subject and teacher', 'Price', 'Status', '']} empty="No session here." rows={sessions.filter((s: any) => !status || s.status === status || (status === 'CANCELLED' && s.status === 'DECLINED')).map((s: any) => [
        <div key="w" className="whitespace-nowrap">{fmtDateTime(s.startsAt)}<p>to {fmtTime(s.endsAt)}</p></div>, <div key="n">{s.student.name}<p className="soft">{s.student.registrationNumber}, {s.student.school}{s.student.phone && `, ${s.student.phone}`}</p></div>, <div key="t">{s.subject.name}<p className="soft">{s.teacher}</p></div>, <span key="m" className="whitespace-nowrap">{money(s.price)}</span>, <div key="s" className="stack"><div className="row"><Tag is={s.status} /><Paid s={s} /></div>{s.note && !isOpen(s) && <p className="soft">{s.note}</p>}</div>,
        me.permissions.includes('sessions.manage') && isOpen(s) && !s.openedAt && new Date(s.startsAt) > new Date() && <Act key="c" label="Cancel" ask="Reason, as the student and teacher will read it" done="Cancelled. Both were told." run={async (note) => { await api('POST', `/sessions/${s.id}/cancel`, { note }); await q.reload(); }} />,
      ])} />}</Load></Panel>
    </Page>
  );
}

export function SessionRoom({ id }: { id: string }) {
  const { me } = useMe();
  const teacher = me.role === 'TEACHER';
  const [room, setRoom] = useState<{ url: string; title: string } | null>(null);
  const [ended, setEnded] = useState(false);
  return (
    <Page title={room?.title ?? 'Personal session'} actions={<Link className="btn quiet" href="/portal/sessions">All sessions</Link>}>
      {ended ? <p className="note good">The session has ended.</p> : !room ? (
        <Panel><p>{teacher ? 'You can open the session 15 minutes before it starts. The student can join after that.' : 'You can join once your teacher opens the session, from 15 minutes before it starts.'}</p><p className="soft">It opens on a separate video page. You choose there if your camera and microphone are on.</p>
          <Act kind="" label={teacher ? 'Open the session' : 'Join the session'} run={async () => setRoom(await api('POST', `/sessions/${id}/join`, {}))} /></Panel>
      ) : (
        <Panel><p>Your room is ready.</p><div className="row"><a className="btn hot" href={room.url} target="_blank" rel="noreferrer">Open the video room</a>{teacher && <Act label="End the session" confirm="The student can no longer join." run={async () => { await api('POST', `/sessions/${id}/end`, {}); setEnded(true); }} />}</div></Panel>
      )}
    </Page>
  );
}
