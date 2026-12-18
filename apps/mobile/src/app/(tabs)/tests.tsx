import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { api, fmtDateTime, useGet, word } from '../../api';
import { askForCamera } from '../../camera';
import { Button, Card, Facts, Line, Load, Screen, T, Tag } from '../../ui';

export const NEXT: Record<string, string> = { PASSED: 'You have passed.', AWAITING_GRADING: 'A teacher is marking your answers.', AWAITING_RELEASE: 'Your result will appear when it is released.', REMEDIAL: 'You have used all your attempts. Speak to your teacher about repeating this part.', CLOSED: 'This test is closed.' };

export default function Tests() {
  const q = useGet<any[]>('/my/assessments');
  const router = useRouter();
  const { reload } = q;
  useFocusEffect(useCallback(() => { void reload(); }, [reload]));
  const exam = (id: string) => router.push({ pathname: '/exam/[id]', params: { id } });
  return (
    <Screen reload={q.reload}>
      <Load q={q} empty="Your teachers have not published a test yet.">{(rows) => rows.map((a) => (
        <Card key={a.id} title={a.title}>
          <T kind="soft">{a.subject.name}, {word(a.kind).toLowerCase()}. {a.questions} questions, {a.durationMinutes} minutes, pass mark {a.passMark}%. Open {fmtDateTime(a.opensAt)} to {fmtDateTime(a.closesAt)}.</T>
          {a.latest !== null && a.latest !== undefined && <Facts items={[['Latest result', `${a.latest}%`], ['Best result', `${a.best}%`]]} />}
          {a.attempts.map((t: any, i: number) => <Line key={t.id} first={!i}><T>Attempt {t.number}, {fmtDateTime(t.submittedAt)}</T><Tag is={t.status} tone={t.passed === false && t.status === 'GRADED' ? 'bad' : undefined}>{t.passed === true ? 'Passed' : t.passed === false && t.status === 'GRADED' ? 'Not passed' : word(t.status)}</Tag><Button quiet label={`See attempt ${t.number}`} onPress={() => router.push({ pathname: '/result/[id]', params: { id: t.id } })} /></Line>)}
          {a.attempts.length > 0 && a.next.state !== 'MAY_ATTEMPT' && <T>{NEXT[a.next.state]}</T>}
          {a.openAttempt ? <Button hot label="Continue" onPress={() => exam(a.openAttempt)} /> : a.canStart && (
            <Button label={a.attempts.length ? 'Try again' : 'Start'}
              confirm={`You have ${a.durationMinutes} minutes. The time continues if you close the app.${a.cameraRequired ? ' This exam uses your camera. You see the picture, and no picture is sent or stored. LearnHub notes if the camera stops or if you leave the app. By starting, you agree to this. If you cannot use a camera, go back and ask your teacher for another arrangement.' : ''}`}
              onPress={async () => {
                if (a.cameraRequired && !(await askForCamera())) throw new Error('Allow the camera in your phone settings, or ask your teacher for another arrangement.');
                exam((await api('POST', `/my/assessments/${a.id}/start`, { cameraConsent: a.cameraRequired })).attemptId);
              }} />
          )}
        </Card>
      ))}</Load>
    </Screen>
  );
}
