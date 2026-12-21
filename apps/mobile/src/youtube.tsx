import WebView from 'react-native-webview';
import { SERVER } from './api';

const HOST = 'https://www.youtube-nocookie.com';

/** Plays a YouTube video inside the app, and reports how far the student watched. */
export function YouTube({ id, title, start, onTime }: { id: string; title: string; start: number; onTime: (seconds: number) => void }) {
  // YouTube refuses to play when it cannot see which site shows the video, so the page carries the address of LearnHub.
  const page = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;height:100%;background:#000}iframe{border:0;width:100%;height:100%}</style>
<iframe src="${HOST}/embed/${id}?enablejsapi=1&playsinline=1&rel=0${start > 5 ? `&start=${Math.floor(start)}` : ''}" allow="autoplay; encrypted-media; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>
<script>
const f = document.querySelector('iframe'); let t = 0, sent = 0;
const send = () => { if (t > 5 && t !== sent) { sent = t; ReactNativeWebView.postMessage(String(t)); } };
const listen = () => f.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '${HOST}');
addEventListener('message', (e) => { if (e.origin !== '${HOST}') return; try { const { info } = JSON.parse(e.data); if (typeof info?.currentTime === 'number') t = Math.floor(info.currentTime); if (info?.playerState === 0 || info?.playerState === 2) send(); } catch {} });
f.onload = listen; setInterval(() => { listen(); send(); }, 15000);
</script>`;
  return (
    <WebView source={{ html: page, baseUrl: SERVER || undefined }} accessibilityLabel={title} style={{ aspectRatio: 16 / 9, backgroundColor: '#000' }} scrollEnabled={false}
      allowsInlineMediaPlayback allowsFullscreenVideo setSupportMultipleWindows={false} originWhitelist={['*']}
      // Links inside the player stay closed, so a student does not leave the lesson for other videos.
      onShouldStartLoadWithRequest={(r) => r.url === 'about:blank' || (SERVER !== '' && r.url.replace(/\/$/, '') === SERVER) || r.url.startsWith(`${HOST}/embed/`) || r.isTopFrame === false}
      onMessage={(e) => { const seconds = Number(e.nativeEvent.data); if (seconds > 0) onTime(seconds); }} />
  );
}
