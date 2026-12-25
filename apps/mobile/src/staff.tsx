import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import { SERVER, useGet, word } from './api';
import { useMe } from './me';
import { Button, Card, Facts, Line, Load, Note, Screen, T, useColors } from './ui';

/** Things waiting for this person: [count, text, where]. A path starting with / opens in the app, others on the website. */
type Waiting = [count: number | null | undefined, text: string, where: string];

export const website = (path: string) => Linking.openURL(`${SERVER}/portal/${path}`);

/** The home page of administrators, head teachers, accountants and Student Affairs. */
export function StaffHome() {
  const { me } = useMe();
  const q = useGet('/dashboard', true);
  const router = useRouter();
  const c = useColors();
  const can = (p: string) => me.permissions?.includes(p);
  const first = me.fullName?.split(' ')[0];
  return (
    <Screen title={first ? `Hello, ${first}` : 'Hello'} reload={q.reload}>
      <T kind="soft">{word(me.role)}{me.school ? `, ${me.school.name}` : ', all schools'}</T>
      {me.agreementDue && <Note kind="wait"><T color={c.wait}>Please read and sign your LearnHub agreement.</T><Button label="Read and sign" onPress={() => router.push('/agreement')} /></Note>}
      <Load q={q}>{(d) => {
        const waiting: Waiting[] = ([
          [d.claimsWaiting, 'Payments to confirm', '/payments'], [d.applications?.SUBMITTED, 'Applications to check', 'applications'], [d.adjustmentsWaiting, 'Corrections to decide', 'corrections'],
          [d.contentWaiting, 'Lessons to approve', 'materials'], [d.integrityWaiting, 'Exams to review', 'exam-reviews'], [d.reportsWaiting, 'Reports to sign', 'reports'], [d.sessionsWaiting, 'Personal sessions waiting for a teacher', 'sessions'],
        ] as Waiting[]).filter(([n]) => n);
        return (
          <>
            <Card title="Waiting for you">
              {waiting.length ? waiting.map(([n, text, where], i) => (
                <Line key={text} first={!i}><T kind="bold">{text}: {n}</T><Button quiet label={where.startsWith('/') ? 'Open' : 'Open on the website'} onPress={() => (where.startsWith('/') ? router.push(where as never) : website(where))} /></Line>
              )) : <T kind="soft">Nothing is waiting for you.</T>}
            </Card>
            {d.students && <Card title={me.school ? `Students of ${me.school.name}` : 'Students'}><Facts items={Object.entries(d.students).map(([k, n]) => [word(k), String(n)])} />{d.lessonsToday !== null && <T>{d.lessonsToday} classes today.</T>}{d.schools !== null && <T>{d.schools} active schools.</T>}<Button quiet label="Find a student" onPress={() => router.push('/students')} /></Card>}
            {d.byCombination?.length > 0 && <Card title="Active students by course"><Facts items={d.byCombination.map((x: any) => [x.code, String(x.count)])} /></Card>}
            {d.marks?.length > 0 && <Card title="Average result by subject">{d.marks.map((m: any, i: number) => <Line key={m.subject} first={!i}><T kind="bold">{m.subject}</T><T>{m.average}%, {m.passed} of {m.total} passed</T></Line>)}</Card>}
            {d.absences?.length > 0 && <Card title="Often absent in the last 30 days">{d.absences.map((a: any, i: number) => <Line key={a.id} first={!i}><T kind="bold">{a.name}</T><T kind="soft">{a.number ?? 'No student ID'}: {a.count} absences</T></Line>)}</Card>}
            {d.staff && <Card title="Accounts"><Facts items={Object.entries(d.staff).map(([k, n]) => [word(k), String(n)])} /></Card>}
            <Card title="More work">
              {can('finance.view') && <Button quiet label="Payments" onPress={() => router.push('/payments')} />}
              {can('students.view') && <Button quiet label="Students" onPress={() => router.push('/students')} />}
              <T kind="soft">Settings, reports, certificates, classes and other long work open on the LearnHub website, where there is more room.</T>
              <Button quiet label="Open the LearnHub website" onPress={() => website('')} />
            </Card>
          </>
        );
      }}</Load>
    </Screen>
  );
}
