import { useRouter } from 'expo-router';
import { useState } from 'react';
import { api, fmtDay, money, useGet } from '../api';
import { Button, Card, Field, Load, Note, Screen, Select, T } from '../ui';

const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** Books a personal session at a time the teacher is free. */
export default function Book() {
  const router = useRouter();
  const q = useGet('/sessions/options');
  const [subjectId, setSubject] = useState('');
  const [teacherId, setTeacher] = useState('');
  const [blocks, setBlocks] = useState('1');
  const [day, setDay] = useState('');
  const [start, setStart] = useState('');
  const [topic, setTopic] = useState('');
  const times = useGet<{ date: string; starts: number[] }[]>(teacherId ? `/sessions/times?teacherId=${teacherId}&blocks=${blocks}` : null);
  const again = () => { setDay(''); setStart(''); };
  return (
    <Screen>
      <Load q={q}>{(o) => {
        if (o.subjects.length === 0) return <Note>No teacher of your subjects can be booked yet. Ask your school.</Note>;
        const teachers = o.subjects.find((s: any) => s.id === subjectId)?.teachers ?? [];
        return (
          <Card>
            <Select label="Subject" value={subjectId} onChange={(v) => { const list = o.subjects.find((s: any) => s.id === v)?.teachers ?? []; setSubject(v); setTeacher(list.length === 1 ? list[0].id : ''); again(); }} items={o.subjects.map((s: any) => [s.id, s.name])} />
            {teachers.length > 0 && <Select label="Teacher" value={teacherId} onChange={(v) => { setTeacher(v); again(); }} items={teachers.map((t: any) => [t.id, t.name])} />}
            <Select label="How long" value={blocks} needed onChange={(v) => { setBlocks(v); again(); }} items={Array.from({ length: o.maxBlocks }, (_, i) => [String(i + 1), `${(i + 1) * o.hours} hours, ${money((i + 1) * o.price)}`])} />
            {teacherId !== '' && <Load q={times} empty="This teacher has no free time in the next three weeks. Try another teacher or a shorter session.">{(days) => (
              <>
                <Select label="Day" value={day} onChange={(v) => { setDay(v); setStart(''); }} items={days.map((d) => [d.date, fmtDay(`${d.date}T10:00:00Z`)])} />
                {day !== '' && <Select label="Starts at (Kigali time)" value={start} onChange={setStart} items={(days.find((d) => d.date === day)?.starts ?? []).map((m) => [String(m), clock(m)])} />}
              </>
            )}</Load>}
            <Field label="What do you want help with?" value={topic} onChangeText={setTopic} multiline />
            <Button label={`Ask for this session, ${money(o.price * Number(blocks))}`} onPress={async () => {
              if (!teacherId || !day || !start) throw new Error('Choose a subject, a teacher, a day and a time.');
              if (!topic.trim()) throw new Error('Write what you want help with.');
              await api('POST', '/sessions', { subjectId, teacherId, blocks: Number(blocks), date: day, start: Number(start), topic: topic.trim() });
              router.back();
            }} />
            <T kind="soft">You pay only after the teacher admits you.</T>
          </Card>
        );
      }}</Load>
    </Screen>
  );
}
