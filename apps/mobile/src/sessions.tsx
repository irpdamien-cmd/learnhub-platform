import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { api, fmtDateTime, fmtTime, money, useGet } from './api';
import { Claim, HowToPay } from './claim';
import { Button, Card, Field, Load, Note, Screen, T, Tag, useColors } from './ui';

const isOpen = (s: any) => s.status === 'REQUESTED' || s.status === 'ADMITTED';
const mayPay = (s: any) => s.status === 'ADMITTED' || s.status === 'HELD';
const canCancel = (s: any) => isOpen(s) && !s.openedAt && Date.parse(s.startsAt) > Date.now();

/** Asks for a reason before the button acts, because the other person reads it. */
function Reason({ label, ask, run }: { label: string; ask: string; run: (note: string) => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  if (!open) return <Button quiet label={label} onPress={() => setOpen(true)} />;
  return (
    <>
      <Field label={ask} value={note} onChangeText={setNote} />
      <Button label={label} onPress={async () => { if (note.trim().length < 3) throw new Error('Write a short reason.'); await run(note.trim()); }} />
      <Button quiet label="Go back" onPress={() => setOpen(false)} />
    </>
  );
}

function Marks({ s, mine }: { s: any; mine?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      <Tag is={s.status}>{mine && s.status === 'REQUESTED' ? 'Waiting for you' : undefined}</Tag>
      {mayPay(s) && <Tag tone={s.paid ? 'good' : 'wait'}>{s.paid ? 'Paid' : s.waitingClaim ? 'Payment being checked' : 'Not paid yet'}</Tag>}
    </View>
  );
}

function useSessions() {
  const q = useGet('/sessions', true);
  const { reload } = q;
  useFocusEffect(useCallback(() => { void reload(); }, [reload]));
  return q;
}

function Pay({ s, done }: { s: any; done: () => Promise<void> }) {
  const q = useGet('/finance/mine');
  const [open, setOpen] = useState(false);
  if (!open) return <Button label="Pay for it" onPress={() => setOpen(true)} />;
  return <Load q={q}>{(a) => <><T>Send exactly {money(s.due)}, apart from your fees.</T><HowToPay to={a.payTo} /><Claim fixed={s.due} sessionId={s.id} done={done} /></>}</Load>;
}

export function StudentSessions() {
  const q = useSessions();
  const router = useRouter();
  const go = (id: string) => router.push({ pathname: '/session/[id]', params: { id } });
  return (
    <Screen reload={q.reload}>
      <T kind="soft">Book a live session alone with your teacher. The teacher confirms the time first. You pay for it apart from your usual fees.</T>
      <Button hot label="Book a session" onPress={() => router.push('/book')} />
      <Load q={q}>{({ sessions, payFirst }) => sessions.length === 0 ? <T kind="soft">You have not booked a session yet.</T> : sessions.map((s: any) => (
        <Card key={s.id} title={`${s.subject.name} with ${s.teacher}`}>
          <Marks s={s} />
          <T kind="bold">{fmtDateTime(s.startsAt)} to {fmtTime(s.endsAt)}</T>
          <T kind="soft">{s.topic}</T>
          {s.note && !isOpen(s) && <Note>{s.note}</Note>}
          {s.status === 'REQUESTED' && <T>Waiting for {s.teacher} to admit you. You pay {money(s.price)} only after that.</T>}
          {s.status === 'ADMITTED' && !s.paid && <T>{s.waitingClaim ? 'The accounts office is checking your payment.' : `Pay ${money(s.due)}${payFirst ? ' before the session, so that it can open' : ''}.`}</T>}
          {mayPay(s) && !s.paid && !s.waitingClaim && <Pay s={s} done={q.reload} />}
          {s.status === 'ADMITTED' && (s.paid || !payFirst) && <Button hot label="Go to the session" onPress={() => go(s.id)} />}
          {canCancel(s) && <Reason label="Cancel" ask="Why do you cancel?" run={async (note) => { await api('POST', `/sessions/${s.id}/cancel`, { note }); await q.reload(); }} />}
        </Card>
      ))}</Load>
    </Screen>
  );
}

/** What a teacher sees first in the app: who asked for a session, and which ones are coming. */
export function TeacherSessions({ due }: { due: boolean }) {
  const q = useSessions();
  const router = useRouter();
  const c = useColors();
  return (
    <Screen title="Personal sessions" reload={q.reload}>
      {due && <Note kind="wait"><T color={c.wait}>Please read and sign your LearnHub agreement.</T><Button label="Read and sign" onPress={() => router.push('/agreement')} /></Note>}
      <Load q={q}>{({ sessions, payFirst }) => {
        const list = sessions.filter(isOpen).sort((a: any, b: any) => Number(a.status !== 'REQUESTED') - Number(b.status !== 'REQUESTED') || a.startsAt.localeCompare(b.startsAt));
        const send = (id: string, what: string, body: object) => api('POST', `/sessions/${id}/${what}`, body).then(q.reload);
        return list.length === 0 ? <T kind="soft">No student has booked a session with you.</T> : list.map((s: any) => (
          <Card key={s.id} title={`${s.student.name}, ${s.subject.name}`}>
            <Marks s={s} mine />
            <T kind="bold">{fmtDateTime(s.startsAt)} to {fmtTime(s.endsAt)}</T>
            <T kind="soft">{s.student.registrationNumber}, {s.student.course}</T>
            <T>{s.topic}</T>
            {s.status === 'REQUESTED' && <><Button label="Admit" confirm={`You will teach ${s.student.name} on ${fmtDateTime(s.startsAt)}.`} onPress={() => send(s.id, 'admit', {})} /><Reason label="Decline" ask="Reason, as the student will read it" run={(note) => send(s.id, 'decline', { note })} /></>}
            {s.status === 'ADMITTED' && (s.paid || !payFirst) && <Button hot label="Go to the session" onPress={() => router.push({ pathname: '/session/[id]', params: { id: s.id } })} />}
            {s.status === 'ADMITTED' && canCancel(s) && <Reason label="Cancel" ask="Reason, as the student will read it" run={(note) => send(s.id, 'cancel', { note })} />}
          </Card>
        ));
      }}</Load>
      <T kind="soft">Lessons, tests and marks are on the LearnHub website.</T>
    </Screen>
  );
}
