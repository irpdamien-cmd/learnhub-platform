import { useLocalSearchParams, useRouter } from 'expo-router';
import { useGet } from '../../api';
import { NEXT } from '../(tabs)/tests';
import { Button, Card, Facts, Line, Load, Note, Screen, T, Tag } from '../../ui';

function answerText(q: any, value: any): string {
  if (value === null || value === undefined || value === '') return 'No answer';
  const name = (list: any[], id: any) => list?.find((c) => c.id === id)?.text ?? String(id);
  if (q.type === 'MULTIPLE_CHOICE') return name(q.options.choices, value);
  if (q.type === 'TRUE_FALSE') return value ? 'True' : 'False';
  if (q.type === 'MULTI_SELECT') return value.map((v: any) => name(q.options.choices, v)).join(', ') || 'No answer';
  if (q.type === 'FILL_BLANKS') return value.map((v: any) => (Array.isArray(v) ? v[0] : v) || '…').join(', ');
  if (q.type === 'MATCHING') return Object.entries(value).map(([l, r]) => `${name(q.options.left, l)} = ${name(q.options.right, r)}`).join('; ');
  return String(value);
}
const keyValue = (q: any, key: any) => ({ SHORT_ANSWER: key.accepted?.[0], FILL_BLANKS: key.blanks, MATCHING: key.pairs, NUMERICAL: key.value } as any)[q.type] ?? key.correct;

export default function Result() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useGet(`/my/assessments/attempts/${id}/result`);
  const router = useRouter();
  return (
    <Screen title={q.data?.title} reload={q.reload}>
      <Load q={q}>{(r) => r.message ? <Note kind="wait">{r.message}</Note> : (
        <>
          <Card>
            {r.percentage === null ? <T>A teacher is marking your written answers. Marks so far: {r.marks} of {r.maxMarks}.</T> : <><T kind="number">{r.percentage}%</T><T>{r.marks} of {r.maxMarks} marks. The pass mark is {r.passMark}%. {r.passed ? 'You passed.' : 'You did not pass this time.'}</T></>}
            {r.number > 1 && r.best !== null && <Facts items={[['Latest result', `${r.latest}%`], ['Best result', `${r.best}%`]]} />}
            {r.feedback && <Note>{r.feedback}</Note>}
            {r.next.state === 'MAY_ATTEMPT' ? <T>You can try {r.next.attemptsLeft} more {r.next.attemptsLeft === 1 ? 'time' : 'times'}.</T> : !['PASSED', 'AWAITING_GRADING'].includes(r.next.state) && <T>{NEXT[r.next.state]}</T>}
          </Card>
          {r.weakTopics.length > 0 && <Card title="Study these before you try again">{r.weakTopics.map((w: any, i: number) => <Line key={w.title} first={!i}><T kind="bold">{w.title}, {w.percentage}%</T>{w.materials.length ? w.materials.map((m: any) => <Button key={m.id} quiet label={m.title} onPress={() => router.push({ pathname: '/lesson/[id]', params: { id: m.id } })} />) : <T kind="soft">Ask your teacher for notes on this topic.</T>}</Line>)}</Card>}
          <Card title="Your answers">{r.questions.map((x: any, i: number) => (
            <Line key={x.id} first={!i}>
              <T kind="bold">{i + 1}. {x.prompt}</T><T>Your answer: {answerText(x, x.answer)}</T>
              {x.key && x.type !== 'ESSAY' && !x.correct && <T>Correct answer: {answerText(x, keyValue(x, x.key))}</T>}
              {x.explanation && <T kind="soft">{x.explanation}</T>}{x.comment && <Note>{x.comment}</Note>}
              <Tag tone={x.marks === null ? 'wait' : x.correct ? 'good' : undefined}>{x.marks === null ? 'Being marked' : `${x.marks} of ${x.maxMarks}`}</Tag>
            </Line>
          ))}</Card>
        </>
      )}</Load>
    </Screen>
  );
}
