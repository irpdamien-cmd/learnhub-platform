'use client';
import { useEffect, useRef, useState } from 'react';

/** The film behind the headline. It stays still for people who ask for less motion or less data, and everyone can stop it. */
export function HeroVideo() {
  const ref = useRef<HTMLVideoElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const saving = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    if (!saving && !matchMedia('(prefers-reduced-motion: reduce)').matches) void ref.current?.play().catch(() => {});
  }, []);
  return (
    <>
      <video ref={ref} src="/hero.mp4" poster="/hero.jpg" muted loop playsInline preload="none" aria-hidden="true" tabIndex={-1} onPlay={() => setOn(true)} onPause={() => setOn(false)} />
      <button type="button" className="film-button" onClick={() => { const v = ref.current!; if (v.paused) void v.play(); else v.pause(); }}>{on ? 'Pause video' : 'Play video'}</button>
    </>
  );
}
