'use client';
import { useEffect, useRef } from 'react';

const HOST = 'https://www.youtube-nocookie.com';

/** Plays a YouTube video inside LearnHub, and reports how far the student watched. */
export function YouTube({ id, title, start = 0, onTime }: { id: string; title: string; start?: number; onTime?: (seconds: number) => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const report = useRef(onTime);
  report.current = onTime;
  useEffect(() => {
    let seconds = 0;
    let sent = 0;
    const send = () => { if (seconds > 5 && seconds !== sent) { sent = seconds; report.current?.(seconds); } };
    // The player answers with its time once somebody listens.
    const listen = () => frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), HOST);
    const hear = (e: MessageEvent) => {
      if (e.origin !== HOST || e.source !== frame.current?.contentWindow || typeof e.data !== 'string') return;
      try {
        const { info } = JSON.parse(e.data);
        if (typeof info?.currentTime === 'number') seconds = Math.floor(info.currentTime);
        // 0 is the end of the video and 2 is a pause.
        if (info?.playerState === 0 || info?.playerState === 2) send();
      } catch { /* a message in another form */ }
    };
    const el = frame.current;
    window.addEventListener('message', hear);
    el?.addEventListener('load', listen);
    listen();
    const timer = setInterval(() => { listen(); send(); }, 30_000);
    return () => { send(); clearInterval(timer); window.removeEventListener('message', hear); el?.removeEventListener('load', listen); };
  }, [id]);
  return <iframe ref={frame} className="tube" title={title} src={`${HOST}/embed/${id}?enablejsapi=1&playsinline=1&rel=0${start > 5 ? `&start=${start}` : ''}`} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />;
}
