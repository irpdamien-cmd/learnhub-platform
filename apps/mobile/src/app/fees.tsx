import * as DocumentPicker from 'expo-document-picker';
import { useState } from 'react';
import { Platform } from 'react-native';
import { api, fmtDate, money, today, useGet } from '../api';
import { useMe } from '../me';
import { openPdf } from '../share';
import { Button, Card, Choice, Facts, Field, Line, Load, Note, Screen, T, Tag } from '../ui';

export default function Fees() {
  const q = useGet('/finance/mine');
  const { reload } = useMe();
  return (
    <Screen reload={q.reload}>
      <Load q={q}>{(a) => (
        <>
          {!a.student.registrationNumber && <Note kind="wait">{`Pay at least ${money(a.initial.amount)} by ${fmtDate(a.initial.dueOn)} to receive your registration number and open your lessons.`}</Note>}
          <Card title="Balance"><T kind="number">{money(a.summary.balance)}</T><Facts items={[['Total fees', money(a.summary.totalFees)], ['Paid and confirmed', money(a.summary.paid)]]} /><T>{a.summary.next ? `Next: ${money(a.summary.next.amount)} by ${fmtDate(a.summary.next.dueOn)}.` : 'You have nothing to pay now.'}</T></Card>
          <Card title="Pay with eKash">
            {a.payTo.account
              ? <Facts items={[['1. On MTN MoMo or Airtel Money, press', a.payTo.code], [`2. Send the money to this ${a.payTo.bank} account`, a.payTo.account], ['3. The name you must see', a.payTo.payee], [`4. As the reference, write your ${a.payTo.firstPayment ? 'application number' : 'student ID'}`, a.payTo.reference]]} />
              : <Note kind="wait">The payment account is not set yet. Ask the accounts office before you send money.</Note>}
            <T>Then tell us about the payment here. It counts after an accountant confirms it.</T>
            <Claim done={async () => { await q.reload(); await reload(); }} />
          </Card>
          {a.claims.length > 0 && <Card title="Payments you told us about">{a.claims.map((c: any, i: number) => <Line key={c.id} first={!i}><T kind="bold">{money(c.amount)}, {fmtDate(c.paidAt)}</T><T kind="soft">{c.reference}</T><Tag is={c.status} />{c.reviewNote && <T>{c.reviewNote}</T>}</Line>)}</Card>}
          <Card title="When to pay">{a.summary.schedule.map((s: any, i: number) => <Line key={`${s.term}${s.label}`} first={!i}><T kind="bold">{money(s.cumulative)} in total by {fmtDate(s.dueOn)}</T><T kind="soft">{s.label}</T><Tag is={s.status} /></Line>)}</Card>
          {a.entries.some((e: any) => e.receipt) && <Card title="Receipts">{a.entries.filter((e: any) => e.receipt).map((e: any) => <Button key={e.id} quiet label={`${e.receipt.number}, ${money(e.amount)}`} onPress={() => openPdf(`/api/finance/receipts/${e.receipt.id}`, `${e.receipt.number}.pdf`)} />)}</Card>}
        </>
      )}</Load>
    </Screen>
  );
}

function Claim({ done }: { done: () => Promise<void> }) {
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [paidAt, setPaidAt] = useState(today());
  const [channel, setChannel] = useState('EKASH');
  const [proof, setProof] = useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [sent, setSent] = useState(false);
  return (
    <>
      <Field label="Amount in RWF" value={amount} onChangeText={(t) => { setAmount(t.replace(/\D/g, '')); setSent(false); }} keyboardType="number-pad" />
      <Choice text="eKash, from MoMo or Airtel Money" on={channel === 'EKASH'} onPress={() => setChannel('EKASH')} /><Choice text="At the bank" on={channel === 'BANK'} onPress={() => setChannel('BANK')} />
      <Field label="Transaction reference" hint="From the message you received after paying." value={reference} onChangeText={setReference} autoCapitalize="characters" />
      <Field label="Date you paid" hint="Year-month-day" value={paidAt} onChangeText={setPaidAt} />
      <Button quiet label={proof ? `Proof: ${proof.name}` : 'Add a screenshot (optional)'} onPress={async () => { const r = await DocumentPicker.getDocumentAsync({ type: ['image/png', 'image/jpeg', 'application/pdf'] }); if (!r.canceled) setProof(r.assets[0] ?? null); }} />
      <Button label="Send payment details" onPress={async () => {
        if (!amount || !reference.trim()) throw new Error('Fill in the amount and the transaction reference.');
        const f = new FormData();
        for (const [k, v] of Object.entries({ amount, channel, reference: reference.trim(), paidAt })) f.append(k, v);
        if (proof) f.append('file', (Platform.OS === 'web' ? proof.file : { uri: proof.uri, name: proof.name, type: proof.mimeType }) as any);
        await api('POST', '/finance/claims', f);
        setAmount(''); setReference(''); setProof(null); setSent(true);
        await done();
      }} />
      {sent && <Note kind="good">Sent. We will tell you when it is confirmed.</Note>}
    </>
  );
}
