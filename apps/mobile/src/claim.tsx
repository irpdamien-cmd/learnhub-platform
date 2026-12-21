import * as DocumentPicker from 'expo-document-picker';
import { useState } from 'react';
import { Platform } from 'react-native';
import { api, today } from './api';
import { Button, Choice, Facts, Field, Note } from './ui';

/** Where the money goes. The steps are the same for fees and for personal sessions. */
export function HowToPay({ to }: { to: any }) {
  return to.account
    ? <Facts items={[['1. On MTN MoMo or Airtel Money, press', to.code], [`2. Send the money to this ${to.bank} account`, to.account], ['3. The name you must see', to.payee], [`4. As the reference, write your ${to.firstPayment ? 'application number' : 'student ID'}`, to.reference]]} />
    : <Note kind="wait">The payment account is not set yet. Ask the accounts office before you send money.</Note>;
}

/** What the student paid. A personal session has its own fixed amount. */
export function Claim({ fixed, sessionId, done }: { fixed?: number; sessionId?: string; done: () => Promise<void> }) {
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [paidAt, setPaidAt] = useState(today());
  const [channel, setChannel] = useState('EKASH');
  const [proof, setProof] = useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [sent, setSent] = useState(false);
  return (
    <>
      {fixed === undefined && <Field label="Amount in RWF" value={amount} onChangeText={(t) => { setAmount(t.replace(/\D/g, '')); setSent(false); }} keyboardType="number-pad" />}
      <Choice text="eKash, from MoMo or Airtel Money" on={channel === 'EKASH'} onPress={() => setChannel('EKASH')} /><Choice text="At the bank" on={channel === 'BANK'} onPress={() => setChannel('BANK')} />
      <Field label="Transaction reference" hint="From the message you received after paying." value={reference} onChangeText={setReference} autoCapitalize="characters" />
      <Field label="Date you paid" hint="Year-month-day" value={paidAt} onChangeText={setPaidAt} />
      <Button quiet label={proof ? `Proof: ${proof.name}` : 'Add a screenshot (optional)'} onPress={async () => { const r = await DocumentPicker.getDocumentAsync({ type: ['image/png', 'image/jpeg', 'application/pdf'] }); if (!r.canceled) setProof(r.assets[0] ?? null); }} />
      <Button label="Send payment details" onPress={async () => {
        const total = fixed ?? amount;
        if (!total || !reference.trim()) throw new Error(fixed === undefined ? 'Fill in the amount and the transaction reference.' : 'Fill in the transaction reference.');
        const f = new FormData();
        for (const [k, v] of Object.entries({ amount: String(total), channel, reference: reference.trim(), paidAt, ...(sessionId ? { sessionId } : {}) })) f.append(k, v);
        if (proof) f.append('file', (Platform.OS === 'web' ? proof.file : { uri: proof.uri, name: proof.name, type: proof.mimeType }) as any);
        await api('POST', '/finance/claims', f);
        setAmount(''); setReference(''); setProof(null); setSent(true);
        await done();
      }} />
      {sent && <Note kind="good">Sent. We will tell you when it is confirmed.</Note>}
    </>
  );
}
