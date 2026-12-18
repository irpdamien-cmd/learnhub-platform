import { useState } from 'react';
import { api, fmtDateTime, useGet } from '../api';
import { useMe } from '../me';
import { enablePush } from '../push';
import { Button, Card, Facts, Field, Line, Load, Note, Screen, T } from '../ui';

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
      <Card title="About you"><Facts items={[['Name', me.fullName], ['Email', me.email], ['Phone', me.phone ?? 'Not given'], ['School', me.school?.name], ['Registration number', me.student?.registrationNumber ?? 'Not given yet']]} /><T kind="soft">To correct your name or phone, write to your school.</T></Card>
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
