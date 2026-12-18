import NetInfo from '@react-native-community/netinfo';
import { Picker } from '@react-native-picker/picker';
import { useKeepAwake } from 'expo-keep-awake';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as ScreenCapture from 'expo-screen-capture';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Modal, Platform, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, ApiError, useGet } from '../../api';
import { ExamCamera } from '../../camera';
import { Button, Card, Choice, Field, Load, Screen, T, useColors } from '../../ui';

export default function Exam() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useGet(`/my/assessments/attempts/${id}`);
  const router = useRouter();
  useEffect(() => { if (q.error?.status === 409) router.replace({ pathname: '/result/[id]', params: { id } }); }, [q.error, id, router]);
  return <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: '#001f54' }}><Load q={q}>{(paper) => <Paper paper={paper} />}</Load></SafeAreaView>;
}

function Paper({ paper }: { paper: any }) {
  useKeepAwake();
  const c = useColors();
  const router = useRouter();
  const [answers, setAnswers] = useState<Record<string, any>>(paper.answers);
  const [state, setState] = useState<'saved' | 'saving' | 'waiting'>('saved');
  const [warning, setWarning] = useState<string | null>(null);
  // The server's clock decides. Only the difference is taken from this phone.
  const [skew] = useState(() => Date.parse(paper.now) - Date.now());
  const [left, setLeft] = useState(() => Date.parse(paper.dueAt) - Date.parse(paper.now));
  const unsaved = useRef<Record<string, any>>({});
  const busy = useRef(false);
  const finished = useRef(false);
  const done = useCallback(() => { finished.current = true; router.replace({ pathname: '/result/[id]', params: { id: paper.id } }); }, [paper.id, router]);

  const save = useCallback(async () => {
    if (busy.current || finished.current || !Object.keys(unsaved.current).length) return;
    busy.current = true;
    const batch = unsaved.current;
    unsaved.current = {};
    setState('saving');
    try {
      await api('PUT', `/my/assessments/attempts/${paper.id}/answers`, { answers: batch });
      setState(Object.keys(unsaved.current).length ? 'saving' : 'saved');
    } catch (e) {
      // Newer answers win over the ones that failed to send.
      unsaved.current = { ...batch, ...unsaved.current };
      setState('waiting');
      if (e instanceof ApiError && e.status === 409) done();
    } finally { busy.current = false; }
  }, [done, paper.id]);

  const submit = useCallback(async () => {
    while (busy.current) await new Promise((r) => setTimeout(r, 100));
    await save();
    if (finished.current) return;
    if (Object.keys(unsaved.current).length) throw new Error('Your last answers are not saved yet. Check your connection and try again.');
    await api('POST', `/my/assessments/attempts/${paper.id}/submit`, {});
    done();
  }, [done, paper.id, save]);

  const signal = useCallback(async (kind: string) => {
    if (!paper.cameraRequired || finished.current) return;
    const r = await api('POST', `/my/assessments/attempts/${paper.id}/integrity`, { kind }).catch(() => null);
    if (r?.warning) setWarning(r.warning);
  }, [paper.cameraRequired, paper.id]);

  useEffect(() => {
    const saver = setInterval(() => void save(), 2000);
    let ended = false;
    const timer = setInterval(() => {
      const ms = Date.parse(paper.dueAt) - (Date.now() + skew);
      setLeft(ms);
      if (ms <= 0 && !ended) { ended = true; void submit().catch(() => { ended = false; }); }
    }, 1000);
    // "inactive" is a call or the notification shade, so only a real move to another app counts.
    const app = AppState.addEventListener('change', (s) => { if (s === 'background') { void save(); void signal('LEFT_PAGE'); } });
    let wasOff = false;
    const net = NetInfo.addEventListener((n) => { if (n.isConnected === false) wasOff = true; else if (wasOff) { wasOff = false; void save(); void signal('NETWORK_INTERRUPTED'); } });
    const back = BackHandler.addEventListener('hardwareBackPress', () => true);
    if (Platform.OS !== 'web') void ScreenCapture.preventScreenCaptureAsync('exam');
    return () => { clearInterval(saver); clearInterval(timer); app.remove(); net(); back.remove(); if (Platform.OS !== 'web') void ScreenCapture.allowScreenCaptureAsync('exam'); };
  }, [paper.dueAt, save, signal, skew, submit]);

  const set = (id: string, v: any) => { setAnswers((a) => ({ ...a, [id]: v })); unsaved.current[id] = v; setState('saving'); };
  const sec = Math.max(0, Math.ceil(left / 1000));
  const open = paper.questions.filter((q: any) => { const v = answers[q.id]; return v === undefined || v === null || v === '' || (Array.isArray(v) && !v.some(Boolean)); }).length;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ backgroundColor: '#001f54', padding: 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1 }}><T kind="bold" color="#fff">{paper.title}</T><T kind="soft" color="#c5d3ee" accessibilityLiveRegion="polite">{state === 'waiting' ? 'No connection. Keep going, we save when it returns.' : state === 'saving' ? 'Saving…' : 'Answers saved'}</T></View>
        <T kind="h1" color="#fff" accessibilityLabel={`${Math.ceil(sec / 60)} minutes left`}>{sec >= 3600 ? `${Math.floor(sec / 3600)}:` : ''}{String(Math.floor((sec % 3600) / 60)).padStart(2, '0')}:{String(sec % 60).padStart(2, '0')}</T>
      </View>
      <Screen>
        {paper.cameraRequired && <ExamCamera signal={signal} />}
        {paper.instructions && <T>{paper.instructions}</T>}
        {paper.questions.map((q: any, i: number) => <Question key={q.id} q={q} n={i + 1} value={answers[q.id]} set={(v) => set(q.id, v)} />)}
        <Button label="Send my answers" confirm={`${open ? `${open} questions have no answer. ` : ''}You cannot change anything after sending.`} onPress={submit} />
      </Screen>
      <Modal visible={warning !== null} transparent animationType="none" onRequestClose={() => setWarning(null)}>
        <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,15,45,0.6)' }}><Card title="Attention"><T>{warning}</T><Button label="Continue my exam" onPress={() => setWarning(null)} /></Card></View>
      </Modal>
    </View>
  );
}

function Question({ q, n, value, set }: { q: any; n: number; value: any; set: (v: any) => void }) {
  const c = useColors();
  const o = q.options;
  const label = `Answer to question ${n}`;
  return (
    <Card>
      <T kind="bold">{n}. {q.prompt} ({q.marks} {q.marks === 1 ? 'mark' : 'marks'})</T>
      {q.type === 'MULTIPLE_CHOICE' && o.choices.map((x: any) => <Choice key={x.id} text={x.text} on={value === x.id} onPress={() => set(x.id)} />)}
      {q.type === 'TRUE_FALSE' && [true, false].map((v) => <Choice key={String(v)} text={v ? 'True' : 'False'} on={value === v} onPress={() => set(v)} />)}
      {q.type === 'MULTI_SELECT' && <><T kind="soft">Choose all that are correct.</T>{o.choices.map((x: any) => { const on = (value ?? []).includes(x.id); return <Choice key={x.id} many text={x.text} on={on} onPress={() => set(on ? value.filter((v: string) => v !== x.id) : [...(value ?? []), x.id])} />; })}</>}
      {q.type === 'SHORT_ANSWER' && <Field label={label} maxLength={300} value={value ?? ''} onChangeText={set} />}
      {q.type === 'NUMERICAL' && <Field label={label} hint={o.unit ? `In ${o.unit}` : undefined} keyboardType="numbers-and-punctuation" maxLength={40} value={value === undefined || value === null ? '' : String(value)} onChangeText={set} />}
      {q.type === 'FILL_BLANKS' && Array.from({ length: o.count }, (_, i) => <Field key={i} label={`Blank ${i + 1}`} maxLength={200} value={value?.[i] ?? ''} onChangeText={(t) => set(Array.from({ length: o.count }, (_, j) => (j === i ? t : (value?.[j] ?? ''))))} />)}
      {q.type === 'MATCHING' && o.left.map((l: any) => <View key={l.id}><T kind="bold">{l.text}</T><View style={{ borderWidth: 1.5, borderColor: c.soft, borderRadius: 8 }}><Picker accessibilityLabel={l.text} selectedValue={value?.[l.id] ?? ''} onValueChange={(v) => set({ ...value, [l.id]: v })} style={{ color: c.ink, backgroundColor: c.card }} dropdownIconColor={c.ink}><Picker.Item label="Choose the match" value="" />{o.right.map((r: any) => <Picker.Item key={r.id} label={r.text} value={r.id} />)}</Picker></View></View>)}
      {q.type === 'ESSAY' && <Field label={label} multiline maxLength={40_000} value={value ?? ''} onChangeText={set} />}
    </Card>
  );
}
