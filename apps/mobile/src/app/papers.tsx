import { useRouter } from 'expo-router';
import { fmtDate, useGet } from '../api';
import { useMe } from '../me';
import { openPdf } from '../share';
import { Button, Card, Facts, Load, Screen, T } from '../ui';

export default function Papers() {
  const { me } = useMe();
  const router = useRouter();
  const active = me.student?.status === 'ACTIVE' || me.student?.status === 'COMPLETED';
  const weeks = useGet<{ weeks: { week: string; to: string }[] }>(active ? '/weekly-reports' : null);
  const week = weeks.data?.weeks[0];
  const now = useGet(week ? `/weekly-reports/${week.week}` : null);
  const certificates = useGet<any[]>(active ? '/certificates/mine' : null);
  return (
    <Screen reload={() => Promise.all([weeks.reload(), now.reload(), certificates.reload()])}>
      {active && <Card title="Weekly report">
        {week && <Load q={now}>{(r) => <Facts items={r.facts.map((f: any) => [f.label, f.value])} />}</Load>}
        {weeks.data?.weeks.slice(0, 4).map((w, i) => <Button key={w.week} quiet label={`Open ${i === 0 ? 'this week' : `${fmtDate(w.week)} to ${fmtDate(w.to)}`}`} onPress={() => openPdf(`/api/weekly-reports/${w.week}/pdf`, `Weekly report ${w.week}.pdf`)} />)}
      </Card>}
      {active && <Card title="My certificate"><Load q={certificates} empty="Your certificate appears here when you have completed the year or your course and Student Affairs has issued it.">{(rows) => rows.map((c) => <Button key={c.id} quiet label={`See certificate ${c.number}`} onPress={() => openPdf(`/api/certificates/${c.id}/pdf`, `${c.number}.pdf`)} />)}</Load></Card>}
      <Card title="Registration form"><T>It holds the details you gave when you applied, and your photo.</T><Button quiet label="Open my registration form" onPress={() => openPdf('/api/records/registration-form', 'Registration form.pdf')} /></Card>
      <Card title="My agreement"><T>{me.agreementDue ? 'You have not signed it yet.' : 'You have signed it.'}</T><Button quiet={!me.agreementDue} label={me.agreementDue ? 'Read and sign' : 'Read my agreement'} onPress={() => router.push('/agreement')} /></Card>
    </Screen>
  );
}
