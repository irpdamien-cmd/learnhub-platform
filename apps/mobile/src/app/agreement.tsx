import { useState } from 'react';
import { api, fmtDateTime, useGet } from '../api';
import { useMe } from '../me';
import { openPdf } from '../share';
import { Button, Card, Choice, Load, Note, Screen, T } from '../ui';

export default function Agreement() {
  const { me, reload } = useMe();
  const q = useGet('/records/agreement');
  const [agree, setAgree] = useState(false);
  return (
    <Screen reload={q.reload}>
      <Load q={q}>{(a) => !a ? <T kind="soft">There is no agreement for your account yet.</T> : (
        <>
          <Card title={a.title}>{a.body.split('\n').filter((l: string) => l.trim()).map((l: string, i: number) => (l.startsWith('# ') ? <T key={i} kind="bold" accessibilityRole="header">{l.slice(2)}</T> : <T key={i}>{l}</T>))}</Card>
          {a.signature ? <Note kind="good">{`Signed by ${a.signature.fullName} on ${fmtDateTime(a.signature.signedAt)}.`}</Note> : (
            <Card title="Sign">
              <Choice many on={agree} onPress={() => setAgree(!agree)} text={`I, ${me.fullName}, have read this agreement and I agree to it.`} />
              <Button label="I agree" disabled={!agree} onPress={async () => { await api('POST', '/records/agreement/sign', { agreementId: a.id, agree: true }); await q.reload(); await reload(); }} />
            </Card>
          )}
          <Button quiet label="Open the PDF" onPress={() => openPdf('/api/records/agreement/pdf', 'LearnHub agreement.pdf')} />
        </>
      )}</Load>
    </Screen>
  );
}
