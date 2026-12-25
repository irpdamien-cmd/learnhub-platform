import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { fmtDate, fmtDateTime, money, SERVER, useGet, word } from '../../api';
import { useMe } from '../../me';
import { TeacherSessions } from '../../sessions';
import { StaffHome } from '../../staff';
import { Button, Card, Line, Load, Note, Screen, T, Tag, useColors, VideoCard, Welcome } from '../../ui';

const APPLICATION: Record<string, string> = { DRAFT: 'Finish your application on the LearnHub website.', DOCUMENTS_REQUESTED: 'We need more documents from you.', REJECTED: 'There is a decision on your application.' };

export default function Start() {
  const { me } = useMe();
  if (me.role === 'TEACHER') return <TeacherSessions due={me.agreementDue} />;
  return me.role === 'STUDENT' ? <Home /> : <StaffHome />;
}

function Home() {
  const { me } = useMe();
  const q = useGet('/dashboard', true);
  const library = useGet<any[]>(me.student?.status === 'ACTIVE' ? '/library' : null, true);
  const all = library.data?.filter((m) => m.kind === 'VIDEO') ?? [];
  const left = all.filter((v) => !v.progress?.completedAt).sort((a, b) => Number(!!b.progress?.seconds) - Number(!!a.progress?.seconds));
  const videos = [...left, ...all.filter((v) => v.progress?.completedAt)].slice(0, 3);
  const c = useColors();
  const router = useRouter();
  const first = me.fullName?.split(' ')[0];
  return (
    <Screen title={first ? `Hello, ${first}` : 'Hello'} reload={() => Promise.all([q.reload(), library.reload()])}>
      {me.agreementDue && <Note kind="wait"><T color={c.wait}>Please read and sign your LearnHub agreement.</T><Button label="Read and sign" onPress={() => router.push('/agreement')} /></Note>}
      <Load q={q}>{(d) => {
        if (!d.student) return <Card><T>{APPLICATION[me.application?.status] ?? 'We are checking your application. We will email you the decision.'}</T><Button label="Open my application" onPress={() => Linking.openURL(`${SERVER}/portal/application`)} /></Card>;
        if (d.student.status === 'AWAITING_PAYMENT') return <Card title="Your application is approved"><T>Make the first payment to receive your registration number.</T><Button label="Go to my fees" onPress={() => router.push('/fees')} /></Card>;
        if (d.student.status !== 'ACTIVE') return <Note kind="wait">{`Your learning account is ${word(d.student.status).toLowerCase()}. Contact your school to find out more.`}</Note>;
        return (
          <>
            <Welcome code={d.student.code} title={d.student.only ? `${d.progress.map((p: any) => p.name).join(', ')} only` : d.student.combination} facts={[['Student ID', d.student.registrationNumber], ['Class', d.student.class ?? 'Coming soon']]} />
            {me.hasPhoto === false && <Note kind="wait"><T color={c.wait}>Add your photo, so your registration form is complete.</T><Button label="Add my photo" onPress={() => router.push('/account')} /></Note>}
            {d.account.overdueAmount > 0 && <Note kind="bad"><T color={c.bad}>{money(d.account.overdueAmount)} is overdue.</T><Button label="Pay my fees" onPress={() => router.push('/fees')} /></Note>}
            <Card title="Your video lessons">
              {videos.map((v) => <VideoCard key={v.id} m={v} where onPress={() => router.push({ pathname: '/lesson/[id]', params: { id: v.id } })} />)}
              {library.data && videos.length === 0 && <T kind="soft">Your teachers have not published a video yet.</T>}
              <Button quiet label="All my lessons" onPress={() => router.push('/library')} />
            </Card>
            <Card title="Next classes">{d.lessons.length ? d.lessons.map((l: any, i: number) => <Line key={l.id} first={!i}><T kind="bold">{l.subject.name}</T><T>{fmtDateTime(l.startsAt)}</T></Line>) : <T kind="soft">No class is planned.</T>}</Card>
            <Card title="Personal sessions">{(d.sessions ?? []).map((s: any, i: number) => <Line key={s.id} first={!i}><T kind="bold">{s.subject.name}</T><T>{fmtDateTime(s.startsAt)}</T><Tag is={s.status} /></Line>)}<T kind="soft">A live session alone with your teacher.</T><Button quiet label={d.sessions?.length ? 'My personal sessions' : 'Book a personal session'} onPress={() => router.push('/sessions')} /></Card>
            <Card title="Tests to do">{d.assessments.length ? d.assessments.map((a: any, i: number) => <Line key={a.id} first={!i}><T kind="bold">{a.title}</T><T kind="soft">{a.subject.name}. Closes {fmtDateTime(a.closesAt)}.</T></Line>) : <T kind="soft">No test is waiting for you.</T>}</Card>
            <Card title="Lessons finished">{d.progress.map((p: any, i: number) => (
              <Line key={p.id} first={!i}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T>{p.name}</T><T kind="soft">{p.total ? `${p.done} of ${p.total}` : 'No lessons yet'}</T></View>
                {p.total > 0 && <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ height: 8, borderRadius: 4, backgroundColor: c.fill }}><View style={{ height: 8, borderRadius: 4, backgroundColor: c.blue, width: `${(p.done / p.total) * 100}%` }} /></View>}
              </Line>
            ))}</Card>
            <Card title="Fees"><T kind="number">{money(d.account.balance)}</T>{d.account.sessionsDue > 0 && <T>And {money(d.account.sessionsDue)} for personal sessions.</T>}<T>{d.account.next ? `Next: ${money(d.account.next.amount)} by ${fmtDate(d.account.next.dueOn)}.` : 'You have nothing to pay now.'}</T></Card>
          </>
        );
      }}</Load>
    </Screen>
  );
}
