import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { addDays, fmtDate, fmtDay, fmtTime, kigaliDay, today, useGet, word } from '../../api';
import { useMe } from '../../me';
import { Button, Card, Line, Load, Screen, T, Tag } from '../../ui';

const monday = (d: string) => addDays(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7));

export default function Timetable() {
  const [from, setFrom] = useState(monday(today()));
  const q = useGet(`/schedule?from=${from}&to=${addDays(from, 6)}`, true);
  const office = useGet<any[]>('/office-classes', true);
  const coming = office.data?.filter((o) => Date.parse(o.endsAt) > Date.now()).sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, 2) ?? [];
  const router = useRouter();
  const teacher = useMe().me.role === 'TEACHER';
  return (
    <Screen reload={q.reload}>
      {coming.length > 0 && <Card title="Monthly class at the office">{coming.map((o, i) => <Line key={o.id} first={!i}><T kind="bold">{fmtDay(o.startsAt)}</T><T>{fmtTime(o.startsAt)} to {fmtTime(o.endsAt)}, {o.place}</T>{o.note && <T kind="soft">{o.note}</T>}{o.cancelledAt && <Tag is="CANCELLED" />}</Line>)}</Card>}
      <T kind="h2">Week of {fmtDate(from)}</T>
      <View style={{ flexDirection: 'row', gap: 8 }}>{([['Before', addDays(from, -7)], ['This week', monday(today())], ['After', addDays(from, 7)]] as const).map(([l, d]) => <View key={l} style={{ flex: 1 }}><Button quiet label={l} onPress={() => setFrom(d)} /></View>)}</View>
      <Load q={q}>{(d) => (
        <>
          {d.events.length > 0 && <Card title="Dates this week">{d.events.map((e: any, i: number) => <Line key={e.id} first={!i}><T kind="bold">{e.title}</T><T kind="soft">{word(e.kind)}, {fmtDate(e.startsAt)}{kigaliDay(e.startsAt) !== kigaliDay(e.endsAt) ? ` to ${fmtDate(e.endsAt)}` : ''}</T></Line>)}</Card>}
          {d.lessons.length + (d.sessions?.length ?? 0) === 0 && <T kind="soft">No class is planned this week.</T>}
          {Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((day) => {
            const list = d.lessons.filter((l: any) => kigaliDay(l.startsAt) === day);
            const own = (d.sessions ?? []).filter((s: any) => kigaliDay(s.startsAt) === day);
            return list.length + own.length > 0 && (
              <Card key={day} title={fmtDay(`${day}T10:00:00Z`)}>{list.map((l: any, i: number) => (
                <Line key={l.id} first={!i}>
                  <T kind="bold">{l.subject.name}</T><T>{fmtTime(l.startsAt)} to {fmtTime(l.endsAt)}, {l.online ? 'online' : l.room?.name}</T><T kind="soft">{l.teacher}</T>
                  {l.status === 'CANCELLED' ? <Tag is="CANCELLED">{`Cancelled: ${l.cancelNote}`}</Tag> : !teacher && l.online && !l.meeting?.endedAt && Date.parse(l.endsAt) + 1_800_000 > Date.now() && <Button label={`Go to ${l.subject.name} class`} onPress={() => router.push({ pathname: '/live/[id]', params: { id: l.id } })} />}
                </Line>
              ))}{own.map((s: any, i: number) => (
                <Line key={s.id} first={!i && list.length === 0}>
                  <T kind="bold">{s.subject.name}</T><T>{fmtTime(s.startsAt)} to {fmtTime(s.endsAt)}, online</T><T kind="soft">Personal session with {teacher ? s.student : s.teacher}</T>
                  {s.status === 'ADMITTED' && <Button hot label="Go to the session" onPress={() => router.push({ pathname: '/session/[id]', params: { id: s.id } })} />}
                </Line>
              ))}</Card>
            );
          })}
        </>
      )}</Load>
      <T kind="soft">All times are Kigali time.</T>
    </Screen>
  );
}
