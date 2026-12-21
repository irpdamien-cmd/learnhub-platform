import { useLocalSearchParams, useRouter } from 'expo-router';
import * as ScreenCapture from 'expo-screen-capture';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { Image, Platform, useWindowDimensions, View } from 'react-native';
import { api, type ApiError, base64, raw, SERVER, useGet, word } from '../../api';
import { keepNote, readNote, removeNote } from '../../offline';
import { PdfView } from '../../pdf';
import { Button, Card, Load, Note, Screen, T } from '../../ui';
import { YouTube } from '../../youtube';

export default function Lesson() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const list = useGet<any[]>('/library', true);
  return <Load q={list}>{(rows) => {
    const item = rows.find((r) => r.id === id);
    return !item ? <Screen><Note kind="wait">This lesson is no longer available.</Note></Screen> : item.kind === 'VIDEO' ? <Video item={item} papers={rows.filter((r) => r.chapter.id === item.chapter.id && r.kind !== 'VIDEO')} reload={list.reload} /> : <Notes item={item} reload={list.reload} />;
  }}</Load>;
}

function Video({ item, papers, reload }: { item: any; papers: any[]; reload: () => Promise<void> }) {
  const router = useRouter();
  const open = useGet(`/library/${item.id}/open`);
  return <Screen title={item.title}><T kind="soft">{item.objective}</T><Load q={open}>{(o) => (o.youtubeId ? <FromYouTube id={o.youtubeId} item={item} reload={reload} /> : <Player url={o.url.startsWith('/') ? `${SERVER}${o.url}` : o.url} item={item} />)}</Load>{papers.length > 0 && <Card title="Notes and materials for this video">{papers.map((p) => <Button key={p.id} quiet label={`${p.title}, ${word(p.kind).toLowerCase()}`} onPress={() => router.push({ pathname: '/lesson/[id]', params: { id: p.id } })} />)}</Card>}</Screen>;
}

function FromYouTube({ id, item, reload }: { id: string; item: any; reload: () => Promise<void> }) {
  // The place where the student stopped, read once: a new value would start the player again.
  const [start] = useState(item.progress?.completedAt ? 0 : (item.progress?.seconds ?? 0));
  return (
    <View style={{ gap: 12 }}>
      <YouTube id={id} title={item.title} start={start} onTime={(seconds) => void api('POST', `/library/${item.id}/progress`, { seconds }).catch(() => {})} />
      {item.description && <T>{item.description}</T>}
      {!item.progress?.completedAt && <Button label="I have finished this video" onPress={async () => { await api('POST', `/library/${item.id}/progress`, { done: true }); await reload(); }} />}
    </View>
  );
}

function Player({ url, item }: { url: string; item: any }) {
  const [problem, setProblem] = useState('');
  const { width } = useWindowDimensions();
  const player = useVideoPlayer({ uri: url, contentType: 'hls', useCaching: false }, (p) => { p.currentTime = item.progress?.seconds ?? 0; p.timeUpdateEventInterval = 30; p.staysActiveInBackground = false; });
  useEffect(() => {
    if (Platform.OS !== 'web') void ScreenCapture.preventScreenCaptureAsync('video');
    let last = 0;
    const send = () => { if (last > 5) void api('POST', `/library/${item.id}/progress`, { seconds: Math.floor(last) }).catch(() => {}); };
    const time = player.addListener('timeUpdate', (e) => { last = e.currentTime; send(); });
    const status = player.addListener('statusChange', (e) => setProblem(e.status === 'error' ? 'This video stopped. Check your connection, then open the lesson again.' : ''));
    return () => { send(); time.remove(); status.remove(); if (Platform.OS !== 'web') void ScreenCapture.allowScreenCaptureAsync('video'); };
  }, [player, item.id]);
  const w = Math.min(width, 720) - 32;
  return <View style={{ gap: 12 }}><VideoView player={player} style={{ width: w, height: (w * 9) / 16, backgroundColor: '#000' }} nativeControls allowsPictureInPicture={false} accessibilityLabel={item.title} />{problem !== '' && <Note kind="wait">{problem}</Note>}{item.description && <T>{item.description}</T>}</View>;
}

function Notes({ item, reload }: { item: any; reload: () => Promise<void> }) {
  const version = item.published.id;
  const [saved, setSaved] = useState(() => readNote(item.id, version));
  const [file, setFile] = useState<{ data: string; mime: string } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let gone = false;
    const kept = readNote(item.id, version);
    if (kept) { const [mime, data] = kept.split('|'); setFile({ mime: mime!, data: data! }); return; }
    void (async () => {
      try {
        const o = await api('GET', `/library/${item.id}/open`);
        const res = await raw('GET', o.url);
        const data = base64(new Uint8Array(await res.arrayBuffer()));
        if (!gone) setFile({ data, mime: o.mime });
      } catch (e) { if (!gone) setError((e as ApiError).message); }
    })();
    return () => { gone = true; };
  }, [item.id, version]);

  const bar = (
    <View style={{ gap: 8, padding: 12 }}>
      {file && item.downloadable && (saved
        ? <Button quiet label="Remove from this phone" onPress={() => { removeNote(item.id, version); setSaved(undefined); }} />
        : <Button quiet label="Keep on this phone" onPress={() => { keepNote(item.id, version, `${file.mime}|${file.data}`); setSaved(readNote(item.id, version)); }} />)}
      {file && !item.progress?.completedAt && <Button label="I have finished this" onPress={async () => { await api('POST', `/library/${item.id}/progress`, { done: true }); await reload(); }} />}
    </View>
  );
  if (file?.mime === 'application/pdf') return <View style={{ flex: 1 }}><PdfView base64={file.data} title={item.title} />{bar}</View>;
  return (
    <Screen title={item.title}>
      <T kind="soft">{item.objective}</T>
      {error !== '' ? <Note kind="bad">{error}</Note> : !file ? <T kind="soft">Opening…</T> : file.mime.startsWith('image/') ? <Image source={{ uri: `data:${file.mime};base64,${file.data}` }} style={{ width: '100%', aspectRatio: 1 }} resizeMode="contain" alt={item.title} /> : <Note>This type of file opens on the LearnHub website.</Note>}
      {bar}
    </Screen>
  );
}
