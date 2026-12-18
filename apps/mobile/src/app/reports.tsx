import { fmtDate, fmtDateTime, useGet, word } from '../api';
import { openPdf } from '../share';
import { Button, Card, Facts, Line, Load, Screen, T, Tag } from '../ui';

export default function Reports() {
  const q = useGet<any[]>('/reports/mine');
  const a = useGet('/schedule/attendance/mine');
  return (
    <Screen reload={() => Promise.all([q.reload(), a.reload()])}>
      <Card title="Signed reports"><Load q={q} empty="Your first report appears here after your head teacher signs it.">{(rows) => rows.map((r, i) => {
        const name = `${r.kind === 'MIDTERM' ? 'Midterm' : 'End of term'}, term ${r.term.number}`;
        return <Line key={r.id} first={!i}><T kind="bold">{name}</T><T kind="soft">{r.term.year.name}. Signed {fmtDate(r.approvedAt)}.</T><Button quiet label={`Open ${name}`} onPress={() => openPdf(`/api/reports/${r.id}/pdf`, `${name}.pdf`)} /></Line>;
      })}</Load></Card>
      <Card title="Attendance"><Load q={a}>{(d) => (
        <>
          <Facts items={Object.entries(d.counts).map(([k, n]) => [word(k), String(n)])} />
          {d.lessons.length === 0 && <T kind="soft">No class is recorded yet.</T>}
          {d.lessons.map((l: any, i: number) => <Line key={`${l.subject}${l.startsAt}`} first={!i}><T kind="bold">{l.subject}</T><T>{fmtDateTime(l.startsAt)}</T><Tag is={l.status} />{l.reason && <T kind="soft">{l.reason}</T>}</Line>)}
        </>
      )}</Load></Card>
    </Screen>
  );
}
