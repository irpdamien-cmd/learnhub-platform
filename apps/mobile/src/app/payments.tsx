import { useState } from 'react';
import { api, fmtDate, fmtDateTime, money, useGet, word } from '../api';
import { useMe } from '../me';
import { Button, Card, Choice, Field, Load, Screen, T, Tag } from '../ui';

const TABS: [string, string][] = [['PENDING', 'Waiting'], ['VERIFIED', 'Confirmed'], ['REJECTED', 'Not confirmed']];

export default function Payments() {
  const [status, setStatus] = useState('PENDING');
  const q = useGet<any[]>(`/finance/claims?status=${status}`);
  const may = useMe().me.permissions?.includes('finance.verify');
  return (
    <Screen reload={q.reload}>
      <T>Find each payment in the bank or eKash records before you confirm it.</T>
      {TABS.map(([v, text]) => <Choice key={v} text={text} on={status === v} onPress={() => setStatus(v)} />)}
      <Load q={q} empty={status === 'PENDING' ? 'No payment is waiting.' : 'Nothing here.'}>{(rows) => rows.map((c) => (
        <Card key={c.id} title={`${money(c.amount)} from ${c.student.user.fullName}`}>
          <T>{c.student.registrationNumber ? `Student ID ${c.student.registrationNumber}` : 'No student ID yet'}. Paid {fmtDate(c.paidAt)} by {word(c.channel)}.</T>
          <T kind="bold">Reference: {c.reference}</T>
          <T kind="soft">{c.session ? `Personal session, ${c.session.subject.name}, ${fmtDateTime(c.session.startsAt)}` : 'Fees'}</T>
          {status === 'PENDING' ? may && <Decide c={c} done={q.reload} /> : <><Tag is={c.status} />{c.reviewNote && <T>{c.reviewNote}</T>}</>}
        </Card>
      ))}</Load>
    </Screen>
  );
}

function Decide({ c, done }: { c: any; done: () => Promise<unknown> }) {
  const [found, setFound] = useState(false);
  const [rra, setRra] = useState('');
  const [note, setNote] = useState('');
  const [refuse, setRefuse] = useState(false);
  const run = (f: () => Promise<unknown>) => async () => { await f(); await done(); };
  return (
    <>
      <Choice many text={`I found ${c.reference} for ${money(c.amount)} in the official records.`} on={found} onPress={() => setFound(!found)} />
      <Field label="RRA receipt number (optional)" value={rra} onChangeText={setRra} />
      <Button label="Confirm payment" disabled={!found} onPress={run(() => api('POST', `/finance/claims/${c.id}/verify`, { checkedAgainstRecords: true, ...(rra.trim() ? { rraNumber: rra.trim() } : {}) }))} />
      {refuse ? (
        <>
          <Field label="Tell the student what is wrong" value={note} onChangeText={setNote} multiline />
          <Button quiet label="Send: payment not found" disabled={!note.trim()} onPress={run(() => api('POST', `/finance/claims/${c.id}/reject`, { note: note.trim() }))} />
        </>
      ) : <Button quiet label="Not found" onPress={() => setRefuse(true)} />}
    </>
  );
}
