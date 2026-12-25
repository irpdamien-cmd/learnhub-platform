import * as DocumentPicker from 'expo-document-picker';
import * as Linking from 'expo-linking';
import { useEffect, useState } from 'react';
import { Image, Platform } from 'react-native';
import { api, base64, fmtDateTime, raw, SERVER, useGet } from '../api';
import { useMe } from '../me';
import { enablePush } from '../push';
import { Button, Card, Facts, Field, Line, Load, Note, Screen, T } from '../ui';

function Photo() {
  const { me, reload } = useMe();
  const [uri, setUri] = useState('');
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!me.hasPhoto) return;
    let gone = false;
    void raw('GET', '/api/records/photo').then(async (r) => { const b = new Uint8Array(await r.arrayBuffer()); if (!gone) setUri(`data:${r.headers.get('content-type') ?? 'image/jpeg'};base64,${base64(b)}`); }).catch(() => {});
    return () => { gone = true; };
  }, [me.hasPhoto, turn]);
  return (
    <Card title="Your photo">
      {uri !== '' && <Image source={{ uri }} alt={`Photo of ${me.fullName}`} style={{ width: 120, height: 150, borderRadius: 10 }} resizeMode="cover" />}
      <T>Add a clear photo of your face, like on an ID card. It is printed on your registration form and your school report.</T>
      <Button label={me.hasPhoto ? 'Change photo' : 'Add photo'} onPress={async () => {
        const r = await DocumentPicker.getDocumentAsync({ type: ['image/png', 'image/jpeg'] });
        const file = r.canceled ? undefined : r.assets[0];
        if (!file) return;
        const f = new FormData();
        f.append('file', (Platform.OS === 'web' ? file.file : { uri: file.uri, name: file.name, type: file.mimeType }) as any);
        await api('POST', '/records/photo', f);
        await reload();
        setTurn((n) => n + 1);
      }} />
    </Card>
  );
}

/** The short user manual of the app. The full one, for every role, is on the website. */
const MANUAL: Record<string, string[]> = {
  STUDENT: [
    'Home shows your next classes, tests and payment.',
    'Lessons: open a subject, watch the video first, then read the notes and materials.',
    'Tests: start a test when it opens. Some tests use the camera; the app tells you first.',
    'My fees: pay with eKash (*182*1*2#) using your student ID as reference, then add the payment so the accountant can confirm it. You get a reminder 3 days before each payment is due.',
    'Personal sessions: book 2 hours with a teacher of your subject. They are paid apart from the term fees.',
    'Messages shows every reminder and decision. They also come by email.',
  ],
  TEACHER: [
    'Home shows your next classes and the sessions students booked.',
    'Timetable: open a class to start it online or take the register.',
    'Personal sessions: admit a session to confirm it, or say why you cannot take it.',
    'Prepare lessons, tests and marks on the LearnHub website. Download the lesson templates below, fill them in, and add them to your lesson.',
  ],
  MAIN_ADMIN: [
    'Home shows what is waiting: payments, applications, corrections, lessons to approve and reports.',
    'Payments: confirm a payment only after you find it in the bank or eKash records.',
    'Students: search by name or student ID.',
    'Staff accounts, fees, schools, courses and settings are on the LearnHub website. Only you can change fees, reverse payments and change staff access.',
  ],
  HEAD_OF_SCHOOL: [
    'Home shows the students of your school and what is waiting for you, such as lessons to approve and reports to sign.',
    'Students: search your students by name or student ID.',
    'Accept applications, put students in classes, approve lessons and sign reports on the LearnHub website.',
  ],
  ACCOUNTANT: [
    'Home shows the payments waiting for you.',
    'Payments: open a payment, find its reference and amount in the bank or eKash records, then confirm it. If you cannot find it, choose Not found and say why.',
    'The first confirmed payment gives the student a student ID automatically.',
    'Students: search by name or student ID to see the balance and late payments.',
    'Every morning you get an email with late payments and payments due soon.',
  ],
  STUDENT_AFFAIRS: [
    'Home shows the applications and students waiting for you.',
    'Students: search by name or student ID.',
    'Check applications, put students in classes and prepare certificates on the LearnHub website.',
  ],
};

/** Lesson templates for teachers, served by the website. */
const TEMPLATES: [file: string, name: string][] = [
  ['LearnHub-lesson-slides.pptx', 'Lesson slides (PowerPoint)'], ['LearnHub-lesson-plan.docx', 'Lesson plan (Word)'],
  ['LearnHub-lesson-notes.docx', 'Lesson notes for students (Word)'], ['LearnHub-test-paper.docx', 'Test or exam paper (Word)'],
];
const PUSH = { on: 'Notifications are on.', refused: 'Allow notifications for LearnHub in your phone settings.', unavailable: 'Notifications are not set up in this version of the app. You still receive emails.' };

export default function Account() {
  const { me } = useMe();
  const sessions = useGet<any[]>('/auth/sessions');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [said, setSaid] = useState('');
  const [push, setPush] = useState('');
  return (
    <Screen>
      <Card title="About you"><Facts items={[['Name', me.fullName], ['Email', me.email], ['Phone', me.phone ?? 'Not given'], ['School', me.school?.name], ...(me.role === 'STUDENT' ? [['Student ID', me.student?.registrationNumber ?? 'Not given yet'] as [string, string]] : [])]} /><T kind="soft">To correct your name or phone, write to your school.</T></Card>
      {me.role === 'STUDENT' && <Photo />}
      <Card title="User manual">
        {(MANUAL[me.role] ?? []).map((line, i) => <T key={i}>{i + 1}. {line}</T>)}
        <Button quiet label="Open the full manual" onPress={() => Linking.openURL(`${SERVER}/portal/help`)} />
      </Card>
      {me.role === 'TEACHER' && <Card title="Lesson templates"><T>In LearnHub colours and Times New Roman. Open one, save a copy, then fill it in.</T>{TEMPLATES.map(([file, name]) => <Button key={file} quiet label={name} onPress={() => Linking.openURL(`${SERVER}/templates/${file}`)} />)}</Card>}
      <Card title="Notifications"><T>Get class reminders and results on this phone.</T><Button label="Turn on notifications" onPress={async () => setPush(PUSH[await enablePush()])} />{push !== '' && <Note>{push}</Note>}</Card>
      <Card title="Change password">
        <Field label="Password now" secureTextEntry autoComplete="current-password" value={current} onChangeText={setCurrent} />
        <Field label="New password" secureTextEntry autoComplete="new-password" value={next} onChangeText={setNext} hint="At least 10 characters." />
        <Button label="Change password" onPress={async () => { setSaid(''); await api('POST', '/auth/password', { current, password: next }); setCurrent(''); setNext(''); setSaid('Your password is changed. Other phones and computers are signed out.'); await sessions.reload(); }} />
        {said !== '' && <Note kind="good">{said}</Note>}
      </Card>
      <Card title="Where you are signed in"><Load q={sessions}>{(rows) => rows.map((x, i) => <Line key={x.id} first={!i}><T>{x.current ? 'This phone' : (x.userAgent ?? 'Unknown device').slice(0, 80)}</T><T kind="soft">{fmtDateTime(x.lastSeenAt ?? x.createdAt)}</T>{!x.current && <Button quiet label="Sign out there" onPress={async () => { await api('DELETE', `/auth/sessions/${x.id}`); await sessions.reload(); }} />}</Line>)}</Load></Card>
    </Screen>
  );
}
