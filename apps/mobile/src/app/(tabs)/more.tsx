import { useRouter } from 'expo-router';
import { signOut, useGet } from '../../api';
import { useMe } from '../../me';
import { disablePush } from '../../push';
import { Button, Screen } from '../../ui';

export default function More() {
  const router = useRouter();
  const messages = useGet('/notifications');
  const { me } = useMe();
  const teacher = me.role === 'TEACHER';
  const staff = !teacher && me.role !== 'STUDENT';
  const can = (p: string) => me.permissions?.includes(p);
  const unread = messages.data?.unread;
  return (
    <Screen>
      <Button quiet label={unread ? `Messages, ${unread} new` : 'Messages'} onPress={() => router.push('/messages')} />
      {staff && can('finance.view') && <Button quiet label="Payments" onPress={() => router.push('/payments')} />}
      {staff && (can('students.view') || can('finance.view')) && <Button quiet label="Students" onPress={() => router.push('/students')} />}
      {!teacher && !staff && (
        <>
          <Button quiet label="Personal sessions" onPress={() => router.push('/sessions')} />
          <Button quiet label="My fees" onPress={() => router.push('/fees')} />
          <Button quiet label="Reports and attendance" onPress={() => router.push('/reports')} />
          <Button quiet label="My papers" onPress={() => router.push('/papers')} />
        </>
      )}
      <Button quiet label="User manual and my account" onPress={() => router.push('/account')} />
      <Button label="Sign out" confirm="Notes saved on this phone are removed." onPress={async () => { await disablePush(); await signOut(); }} />
    </Screen>
  );
}
