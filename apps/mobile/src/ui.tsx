import { type ReactNode, useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, type TextProps, TextInput, type TextInputProps, useColorScheme, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { type Query, word } from './api';

const light = { navy: '#001f54', orange: '#ff7a00', blue: '#005fcc', bg: '#f3f5f9', card: '#ffffff', ink: '#0d1b36', soft: '#4d5a75', line: '#d3d9e5', fill: '#e9edf5', good: '#0b6b3a', goodBg: '#dcf3e6', bad: '#a3180e', badBg: '#fde5e2', wait: '#7a4a00', waitBg: '#ffedd0', btn: '#001f54', btnInk: '#ffffff' };
const dark: typeof light = { navy: '#001f54', orange: '#ff7a00', blue: '#7ab5ff', bg: '#071226', card: '#0f1e3b', ink: '#edf2fc', soft: '#aab7d1', line: '#2b3d63', fill: '#182a4e', good: '#7fe0ab', goodBg: '#10382a', bad: '#ffa99f', badBg: '#4a1a1a', wait: '#ffc978', waitBg: '#43300f', btn: '#ff9a3d', btnInk: '#14100a' };
export const useColors = () => (useColorScheme() === 'dark' ? dark : light);
export const FONT = { body: 'AtkinsonHyperlegibleNext_400Regular', bold: 'AtkinsonHyperlegibleNext_700Bold', display: 'BricolageGrotesque_700Bold' };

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
export function Note({ kind = 'plain', children }: { kind?: 'plain' | 'good' | 'bad' | 'wait'; children: ReactNode }) {
  const c = useColors();
  const [bg, ink] = { plain: [c.fill, c.ink], good: [c.goodBg, c.good], bad: [c.badBg, c.bad], wait: [c.waitBg, c.wait] }[kind] as [string, string];
  return <View accessibilityLiveRegion="polite" accessibilityRole={kind === 'bad' ? 'alert' : undefined} style={[s.note, { backgroundColor: bg }]}>{typeof children === 'string' ? <T color={ink}>{children}</T> : children}</View>;
}
const TONE: Record<string, 'good' | 'bad' | 'wait'> = { ACTIVE: 'good', VERIFIED: 'good', PAID: 'good', PRESENT: 'good', GRADED: 'good', REJECTED: 'bad', ABSENT: 'bad', OVERDUE: 'bad', CANCELLED: 'bad', PENDING: 'wait', LATE: 'wait', DUE: 'wait', SUBMITTED: 'wait', PENDING_GRADING: 'wait' };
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
        style={({ pressed }) => [s.button, { backgroundColor: quiet ? 'transparent' : hot ? c.orange : c.btn, borderColor: quiet ? c.soft : 'transparent', opacity: off ? 0.6 : pressed ? 0.8 : 1 }]}>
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
  body: { fontFamily: FONT.body, fontSize: 16.5, lineHeight: 24 }, soft: { fontFamily: FONT.body, fontSize: 15.5, lineHeight: 22 }, bold: { fontFamily: FONT.bold, fontSize: 16.5, lineHeight: 24 },
  h1: { fontFamily: FONT.display, fontSize: 28, lineHeight: 33 }, h2: { fontFamily: FONT.display, fontSize: 20, lineHeight: 25 }, number: { fontFamily: FONT.display, fontSize: 32, lineHeight: 38 },
  screen: { padding: 16, paddingBottom: 48, gap: 16, width: '100%', maxWidth: 720, alignSelf: 'center' }, card: { borderWidth: 1, borderRadius: 10, padding: 16, gap: 10 }, note: { borderRadius: 8, padding: 14, gap: 10 },
  tag: { alignSelf: 'flex-start', fontFamily: FONT.bold, fontSize: 14, lineHeight: 20, paddingHorizontal: 10, paddingVertical: 2, borderRadius: 14, overflow: 'hidden' },
  line: { paddingVertical: 10, gap: 4 }, button: { minHeight: 48, paddingHorizontal: 18, borderRadius: 8, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  input: { minHeight: 48, borderWidth: 1.5, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontFamily: FONT.body, fontSize: 16.5 },
  choice: { flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: 48, padding: 12, borderWidth: 1.5, borderRadius: 8 },
});
