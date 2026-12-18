import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { Pressable } from 'react-native';
import { useGet, word } from '../../api';
import { readNote } from '../../offline';
import { Card, Line, Load, Screen, T, Tag, useColors } from '../../ui';

export default function Library() {
  const q = useGet<any[]>('/library', true);
  const router = useRouter();
  const c = useColors();
  const { reload } = q;
  useFocusEffect(useCallback(() => { void reload(); }, [reload]));
  return (
    <Screen reload={q.reload}>
      <T kind="soft">Lessons of your combination, checked by a head teacher.</T>
      <Load q={q} empty="No lesson is published for your subjects yet. We will tell you when one arrives.">{(rows) => [...new Map(rows.map((r) => [r.chapter.id, r])).values()].map((ch) => (
        <Card key={ch.chapter.id} title={`${ch.subject.name}, chapter ${ch.chapter.number}: ${ch.chapter.title}`}>
          {rows.filter((r) => r.chapter.id === ch.chapter.id).map((r, i) => (
            <Pressable key={r.id} accessibilityRole="link" accessibilityLabel={`${r.title}, ${word(r.kind)}`} onPress={() => router.push({ pathname: '/lesson/[id]', params: { id: r.id } })}>
              <Line first={!i}>
                <T kind="bold" color={c.blue}>{r.title}</T>
                <T kind="soft">{word(r.kind)}{r.published.durationSeconds ? `, ${Math.max(1, Math.round(r.published.durationSeconds / 60))} min` : ''}. {r.objective}</T>
                {r.progress?.completedAt ? <Tag tone="good">Finished</Tag> : r.progress?.seconds ? <Tag>Started</Tag> : null}
                {r.kind !== 'VIDEO' && readNote(r.id, r.published.id) !== undefined && <Tag>Saved on this phone</Tag>}
              </Line>
            </Pressable>
          ))}
        </Card>
      ))}</Load>
    </Screen>
  );
}
