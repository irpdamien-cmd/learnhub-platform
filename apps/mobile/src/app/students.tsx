import { useState } from 'react';
import { money, useGet, word } from '../api';
import { useMe } from '../me';
import { website } from '../staff';
import { Button, Card, Field, Load, Screen, T, Tag } from '../ui';

export default function Students() {
  const [text, setText] = useState('');
  const [find, setFind] = useState('');
  const finance = useMe().me.permissions?.includes('finance.view');
  // The accountant searches the fee accounts; the others search the student records.
  const q = useGet<any[]>(`${finance ? '/finance/students' : '/students'}?q=${encodeURIComponent(find)}`);
  return (
    <Screen reload={q.reload}>
      <Field label="Name or student ID" value={text} onChangeText={setText} onSubmitEditing={() => setFind(text.trim())} returnKeyType="search" autoCapitalize="none" />
      <Button label="Search" onPress={() => setFind(text.trim())} />
      <Load q={q} empty="No student found.">{(rows) => rows.map((s) => (
        <Card key={s.id} title={s.name ?? s.user?.fullName}>
          <T kind="bold">{s.registrationNumber ?? 'No student ID yet'}</T>
          <T kind="soft">{typeof s.school === 'string' ? s.school : s.school?.name}, {typeof s.combination === 'string' ? s.combination : s.combination?.code}{s.class ? `, ${s.class.name}` : ''}{s.subjectIds?.length ? ', some subjects only' : ''}</T>
          {s.balance !== undefined && <T>Balance: {money(s.balance)}{s.overdueAmount > 0 ? `, ${money(s.overdueAmount)} late` : ''}</T>}
          <Tag is={s.status}>{word(s.status)}</Tag>
          {finance && <Button quiet label="Payment history on the website" onPress={() => website(`accounts/${s.id}`)} />}
        </Card>
      ))}</Load>
    </Screen>
  );
}
