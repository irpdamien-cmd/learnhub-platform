import { useRouter } from 'expo-router';
import { fmtDate, money, useGet } from '../api';
import { Claim, HowToPay } from '../claim';
import { useMe } from '../me';
import { openPdf } from '../share';
import { Button, Card, Facts, Line, Load, Note, Screen, T, Tag } from '../ui';

export default function Fees() {
  const q = useGet('/finance/mine');
  const { reload } = useMe();
  const router = useRouter();
  return (
    <Screen reload={q.reload}>
      <Load q={q}>{(a) => (
        <>
          {!a.student.registrationNumber && <Note kind="wait">{`Pay at least ${money(a.initial.amount)} by ${fmtDate(a.initial.dueOn)} to receive your registration number and open your lessons.`}</Note>}
          <Card title="Balance"><T kind="number">{money(a.summary.balance)}</T><Facts items={[['Total fees', money(a.summary.totalFees)], ['Paid and confirmed', money(a.summary.paid)]]} /><T>{a.summary.next ? `Next: ${money(a.summary.next.amount)} by ${fmtDate(a.summary.next.dueOn)}.` : 'You have nothing to pay now.'}</T></Card>
          {a.summary.sessionsDue > 0 && <Card title="Personal sessions"><T>You also have {money(a.summary.sessionsDue)} to pay for personal sessions.</T><Button quiet label="Pay for a session" onPress={() => router.push('/sessions')} /></Card>}
          <Card title="Pay with eKash">
            <HowToPay to={a.payTo} />
            <T>Then tell us about the payment here. It counts after an accountant confirms it.</T>
            <Claim done={async () => { await q.reload(); await reload(); }} />
          </Card>
          {a.claims.length > 0 && <Card title="Payments you told us about">{a.claims.map((c: any, i: number) => <Line key={c.id} first={!i}><T kind="bold">{money(c.amount)}, {fmtDate(c.paidAt)}</T><T kind="soft">{c.session ? `Personal session, ${c.session.subject.name}` : 'Fees'}. {c.reference}</T><Tag is={c.status} />{c.reviewNote && <T>{c.reviewNote}</T>}</Line>)}</Card>}
          <Card title="When to pay">{a.summary.schedule.map((s: any, i: number) => <Line key={`${s.term}${s.label}`} first={!i}><T kind="bold">{money(s.cumulative)} in total by {fmtDate(s.dueOn)}</T><T kind="soft">{s.label}</T><Tag is={s.status} /></Line>)}</Card>
          {a.entries.some((e: any) => e.receipt) && <Card title="Receipts">{a.entries.filter((e: any) => e.receipt).map((e: any) => <Button key={e.id} quiet label={`${e.receipt.number}, ${money(e.amount)}`} onPress={() => openPdf(`/api/finance/receipts/${e.receipt.id}`, `${e.receipt.number}.pdf`)} />)}</Card>}
        </>
      )}</Load>
    </Screen>
  );
}
