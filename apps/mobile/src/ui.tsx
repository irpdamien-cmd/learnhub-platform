import { Picker } from '@react-native-picker/picker';
import { type ReactNode, useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Image, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, type TextProps, TextInput, type TextInputProps, useColorScheme, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { type Query, SERVER, word } from './api';

const light = { navy: '#001f54', orange: '#ff7a00', blue: '#005fcc', bg: '#f3f5f9', card: '#ffffff', ink: '#0d1b36', soft: '#4d5a75', line: '#d3d9e5', fill: '#e9edf5', good: '#0b6b3a', goodBg: '#dcf3e6', bad: '#a3180e', badBg: '#fde5e2', wait: '#7a4a00', waitBg: '#ffedd0', btn: '#001f54', btnInk: '#ffffff', btnEdge: '#00102e' };
const dark: typeof light = { navy: '#001f54', orange: '#ff7a00', blue: '#7ab5ff', bg: '#071226', card: '#0f1e3b', ink: '#edf2fc', soft: '#aab7d1', line: '#2b3d63', fill: '#182a4e', good: '#7fe0ab', goodBg: '#10382a', bad: '#ffa99f', badBg: '#4a1a1a', wait: '#ffc978', waitBg: '#43300f', btn: '#ff9a3d', btnInk: '#14100a', btnEdge: '#a84e00' };
export const useColors = () => (useColorScheme() === 'dark' ? dark : light);
// Times New Roman, where the device has it. Android phones do not, so they get Tinos: the same letter shapes and widths.
const times = Platform.OS === 'ios' ? { body: 'Times New Roman', bold: 'TimesNewRomanPS-BoldMT' } : { body: 'Tinos_400Regular', bold: 'Tinos_700Bold' };
export const FONT = Platform.OS === 'web' ? { body: '"Times New Roman", Tinos_400Regular', bold: '"Times New Roman", Tinos_700Bold', display: '"Times New Roman", Tinos_700Bold' } : { ...times, display: times.bold };
const heavy = Platform.OS === 'web' ? { fontWeight: '700' as const } : {};

type Kind = 'body' | 'soft' | 'bold' | 'h1' | 'h2' | 'number';
export function T({ kind = 'body', color, style, ...p }: TextProps & { kind?: Kind; color?: string }) {
  const c = useColors();
  return <Text accessibilityRole={kind === 'h1' || kind === 'h2' ? 'header' : undefined} {...p} style={[s[kind], { color: color ?? (kind === 'soft' ? c.soft : c.ink) }, style]} />;
}

/** A page that scrolls and reloads when pulled down. */
export function Screen({ title, children, reload }: { title?: string; children: ReactNode; reload?: () => Promise<unknown> }) {
  const c = useColors();
  const [busy, setBusy] = useState(false);
  const pull = useCallback(async () => { setBusy(true); await reload?.(); setBusy(false); }, [reload]);
  return (
    <SafeAreaView edges={['left', 'right']} style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView contentContainerStyle={s.screen} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets refreshControl={reload ? <RefreshControl refreshing={busy} onRefresh={pull} tintColor={c.soft} /> : undefined}>
        {title && <T kind="h1">{title}</T>}
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}
export function Card({ title, children }: { title?: string; children: ReactNode }) {
  const c = useColors();
  return <View style={[s.card, { backgroundColor: c.card, borderColor: c.line }]}>{title && <T kind="h2">{title}</T>}{children}</View>;
}
/** The first thing a student sees: who they are here and what they study. */
export function Welcome({ code, title, facts }: { code: string; title: string; facts: [string, string][] }) {
  return <View style={s.welcome}><Blocks code={code} /><T kind="h2" color="#ffffff">{title}</T><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 18 }}>{facts.map(([k, v]) => <View key={k} accessible><T kind="soft" color="#c9d6ef">{k}</T><T kind="bold" color="#ffffff">{v}</T></View>)}</View></View>;
}
export function Note({ kind = 'plain', children }: { kind?: 'plain' | 'good' | 'bad' | 'wait'; children: ReactNode }) {
  const c = useColors();
  const [bg, ink] = { plain: [c.fill, c.ink], good: [c.goodBg, c.good], bad: [c.badBg, c.bad], wait: [c.waitBg, c.wait] }[kind] as [string, string];
  return <View accessibilityLiveRegion="polite" accessibilityRole={kind === 'bad' ? 'alert' : undefined} style={[s.note, { backgroundColor: bg }]}>{typeof children === 'string' ? <T color={ink}>{children}</T> : children}</View>;
}
const TONE: Record<string, 'good' | 'bad' | 'wait'> = { REQUESTED: 'wait', ADMITTED: 'good', HELD: 'good', DECLINED: 'bad', ACTIVE: 'good', VERIFIED: 'good', PAID: 'good', PRESENT: 'good', GRADED: 'good', REJECTED: 'bad', ABSENT: 'bad', OVERDUE: 'bad', CANCELLED: 'bad', PENDING: 'wait', LATE: 'wait', DUE: 'wait', SUBMITTED: 'wait', PENDING_GRADING: 'wait' };
export function Tag({ is, children, tone }: { is?: string; children?: string; tone?: 'good' | 'bad' | 'wait' }) {
  const c = useColors();
  const t = tone ?? (is ? TONE[is] : undefined);
  return <Text style={[s.tag, { backgroundColor: t ? c[`${t}Bg`] : c.fill, color: t ? c[t] : c.ink }]}>{children ?? word(is)}</Text>;
}
export function Line({ children, first }: { children: ReactNode; first?: boolean }) {
  const c = useColors();
  return <View style={[s.line, first ? null : { borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.line }]}>{children}</View>;
}
export function Facts({ items }: { items: [string, string | number | null | undefined][] }) {
  return <View style={{ gap: 10 }}>{items.map(([k, v]) => <View key={k} accessible><T kind="soft">{k}</T><T kind="bold">{v ?? ''}</T></View>)}</View>;
}

/** The letters of the course as blocks with a lit face and a dark side, as on the website. */
export function Blocks({ code }: { code: string }) {
  // A long name gets smaller blocks, so that it stays on one line.
  const k = Math.min(1, 5.5 / code.length);
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden style={{ flexDirection: 'row', gap: 10 * k }}>
      {[...code].map((l, i) => (
        <View key={i} style={{ width: 50 * k, height: 52 * k, borderRadius: 7, backgroundColor: i % 2 ? '#1f5bd0' : '#ffffff', borderRightWidth: 7 * k, borderBottomWidth: 7 * k, borderRightColor: i % 2 ? '#0b3a94' : '#c3cfe6', borderBottomColor: i % 2 ? '#08296b' : '#93a5cc', alignItems: 'center', justifyContent: 'center', transform: [{ rotate: `${[-5, 3, -2, 4, -4][i % 5]}deg` }] }}>
          <Text allowFontScaling={false} style={[heavy, { fontFamily: FONT.display, fontSize: 28 * k, lineHeight: 34 * k, color: i % 2 ? '#ffffff' : '#001f54' }]}>{l}</Text>
        </View>
      ))}
    </View>
  );
}

/** A video with its picture, its length and how far the student is. */
export function VideoCard({ m, where, onPress }: { m: any; where?: boolean; onPress: () => void }) {
  const c = useColors();
  const total = m.published?.durationSeconds ?? 0;
  const seen = m.progress?.completedAt ? 1 : total ? Math.min(1, (m.progress?.seconds ?? 0) / total) : 0;
  const [noPicture, setNoPicture] = useState(false);
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={`${m.title}, video`} onPress={onPress} style={({ pressed }) => [s.video, { backgroundColor: c.card, borderColor: c.line, borderBottomColor: c.btn, transform: [{ translateY: pressed ? 3 : 0 }] }]}>
      <View style={{ aspectRatio: 16 / 9, backgroundColor: c.navy, justifyContent: 'flex-end' }}>
        {m.poster && !noPicture && <Image source={{ uri: m.poster.startsWith('/') ? `${SERVER}${m.poster}` : m.poster }} alt="" style={StyleSheet.absoluteFill} resizeMode="cover" onError={() => setNoPicture(true)} />}
        <View style={s.play}><View style={s.arrow} /></View>
        {total > 0 && <Text style={s.length}>{total < 60 ? `${Math.round(total)} s` : `${Math.round(total / 60)} min`}</Text>}
        {seen > 0 && <View style={{ height: 6, backgroundColor: 'rgba(0,0,0,0.5)' }}><View style={{ height: 6, width: `${seen * 100}%`, backgroundColor: c.orange }} /></View>}
      </View>
      <View style={{ padding: 12, gap: 4 }}>
        <T kind="bold">{m.title}</T><T kind="soft">{where ? `${m.subject.name}, chapter ${m.chapter.number}: ${m.chapter.title}` : m.objective}</T>
        {m.progress?.completedAt ? <Tag tone="good">Finished</Tag> : m.progress?.seconds ? <Tag>Continue</Tag> : null}
      </View>
    </Pressable>
  );
}

/** A button that shows when it is working and says what went wrong. */
export function Button({ label, onPress, quiet, hot, confirm, disabled }: { label: string; onPress: () => unknown; quiet?: boolean; hot?: boolean; confirm?: string; disabled?: boolean }) {
  const c = useColors();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    setBusy(true);
    setError('');
    try { await onPress(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const press = () => {
    if (!confirm) return void go();
    if (Platform.OS === 'web') { if (globalThis.confirm(`${label}\n${confirm}`)) void go(); return; }
    Alert.alert(label, confirm, [{ text: 'Go back', style: 'cancel' }, { text: label, onPress: () => void go() }]);
  };
  const off = busy || disabled;
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!off, busy }} disabled={off} onPress={press}
        style={({ pressed }) => [s.button, { backgroundColor: quiet ? c.card : hot ? c.orange : c.btn, borderColor: quiet ? c.line : 'transparent', borderBottomColor: quiet ? c.soft : hot ? '#a84e00' : c.btnEdge, borderBottomWidth: pressed ? 1.5 : 4, marginTop: pressed ? 2.5 : 0, opacity: off ? 0.6 : 1 }]}>
        {busy ? <ActivityIndicator color={quiet ? c.ink : hot ? '#1a0d00' : c.btnInk} /> : <Text style={[s.bold, { color: quiet ? c.ink : hot ? '#1a0d00' : c.btnInk }]}>{label}</Text>}
      </Pressable>
      {error !== '' && <Note kind="bad">{error}</Note>}
    </>
  );
}
export function Field({ label, hint, ...p }: TextInputProps & { label: string; hint?: string }) {
  const c = useColors();
  return (
    <View style={{ gap: 4 }}>
      <T kind="bold">{label}</T>
      <TextInput accessibilityLabel={label} accessibilityHint={hint} placeholderTextColor={c.soft} {...(p.secureTextEntry ? { autoCapitalize: 'none' as const, autoCorrect: false, spellCheck: false } : {})} {...p} style={[s.input, { color: c.ink, borderColor: c.soft, backgroundColor: c.card }, p.multiline && { minHeight: 160, textAlignVertical: 'top' }]} />
      {hint && <T kind="soft">{hint}</T>}
    </View>
  );
}
/** One of many. With `needed`, a value is always chosen. */
export function Select({ label, value, items, onChange, needed }: { label: string; value: string; items: [value: string, text: string][]; onChange: (value: string) => void; needed?: boolean }) {
  const c = useColors();
  return (
    <View style={{ gap: 4 }}>
      <T kind="bold">{label}</T>
      <View style={{ borderWidth: 1.5, borderColor: c.soft, borderRadius: 8, overflow: 'hidden' }}>
        <Picker accessibilityLabel={label} selectedValue={value} onValueChange={(v) => onChange(String(v))} style={{ color: c.ink, backgroundColor: c.card, minHeight: 48, fontSize: 16.5, fontFamily: FONT.body, borderWidth: 0, paddingHorizontal: 10 }} dropdownIconColor={c.ink}>
          {!needed && <Picker.Item label="Choose" value="" />}
          {items.map(([v, text]) => <Picker.Item key={v} label={text} value={v} />)}
        </Picker>
      </View>
    </View>
  );
}
/** One choice in a list, as a radio button or a tick box. */
export function Choice({ text, on, many, onPress }: { text: string; on: boolean; many?: boolean; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole={many ? 'checkbox' : 'radio'} accessibilityLabel={text} accessibilityState={{ checked: on }} aria-checked={on} onPress={onPress} style={[s.choice, { borderColor: on ? c.blue : c.line, backgroundColor: on ? c.fill : c.card }]}>
      <View style={{ width: 22, height: 22, borderWidth: 2, borderColor: on ? c.blue : c.soft, borderRadius: many ? 5 : 11, alignItems: 'center', justifyContent: 'center' }}>{on && <View style={{ width: 11, height: 11, borderRadius: many ? 2 : 6, backgroundColor: c.blue }} />}</View>
      <T style={{ flex: 1 }}>{text}</T>
    </Pressable>
  );
}
export function Load<D>({ q, empty, children }: { q: Query<D>; empty?: string; children: (data: D) => ReactNode }) {
  const c = useColors();
  if (q.error && q.data === undefined) return <Note kind="bad"><T color={c.bad}>{q.error.message}</T><Button quiet label="Try again" onPress={q.reload} /></Note>;
  if (q.data === undefined) return <ActivityIndicator accessibilityLabel="Loading" color={c.soft} style={{ margin: 24 }} />;
  return <>{q.saved && <Note kind="wait">You have no connection. This is the copy saved on your phone.</Note>}{empty && Array.isArray(q.data) && q.data.length === 0 ? <T kind="soft">{empty}</T> : children(q.data)}</>;
}

const s = StyleSheet.create({
  body: { fontFamily: FONT.body, fontSize: 17.5, lineHeight: 25 }, soft: { fontFamily: FONT.body, fontSize: 16.5, lineHeight: 23 }, bold: { ...heavy, fontFamily: FONT.bold, fontSize: 17.5, lineHeight: 24 },
  h1: { ...heavy, fontFamily: FONT.display, fontSize: 30, lineHeight: 35 }, h2: { ...heavy, fontFamily: FONT.display, fontSize: 21.5, lineHeight: 26 }, number: { ...heavy, fontFamily: FONT.display, fontSize: 32, lineHeight: 38 },
  screen: { padding: 16, paddingBottom: 48, gap: 16, width: '100%', maxWidth: 720, alignSelf: 'center' }, card: { borderWidth: 1, borderRadius: 12, padding: 16, gap: 10, boxShadow: '0 2px 4px rgba(0,31,84,0.08), 0 10px 22px rgba(0,31,84,0.09)' },
  video: { borderWidth: 1, borderBottomWidth: 6, borderRadius: 12, overflow: 'hidden' },
  play: { position: 'absolute', left: 12, bottom: 14, width: 48, height: 48, borderRadius: 24, backgroundColor: '#ff7a00', borderBottomWidth: 5, borderColor: '#a84e00', alignItems: 'center', justifyContent: 'center' },
  arrow: { marginLeft: 5, borderLeftWidth: 15, borderTopWidth: 9, borderBottomWidth: 9, borderLeftColor: '#1a0d00', borderTopColor: 'transparent', borderBottomColor: 'transparent' },
  length: { position: 'absolute', right: 10, bottom: 14, color: '#ffffff', backgroundColor: 'rgba(0,0,0,0.75)', fontFamily: FONT.body, fontSize: 15, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 5 },
  welcome: { borderRadius: 14, padding: 18, gap: 14, backgroundColor: '#001f54', borderBottomWidth: 6, borderColor: '#ff7a00' }, note: { borderRadius: 8, padding: 14, gap: 10 },
  tag: { ...heavy, alignSelf: 'flex-start', fontFamily: FONT.bold, fontSize: 14, lineHeight: 20, paddingHorizontal: 10, paddingVertical: 2, borderRadius: 14, overflow: 'hidden' },
  line: { paddingVertical: 10, gap: 4 }, button: { minHeight: 48, paddingHorizontal: 18, borderRadius: 8, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  input: { minHeight: 48, borderWidth: 1.5, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontFamily: FONT.body, fontSize: 16.5 },
  choice: { flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: 48, padding: 12, borderWidth: 1.5, borderRadius: 8 },
});
