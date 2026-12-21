// Used only when the app's screens are tested in a browser. Phones use youtube.tsx.
export function YouTube({ id, title }: { id: string; title: string; start: number; onTime: (seconds: number) => void }) {
  return <iframe title={title} src={`https://www.youtube-nocookie.com/embed/${id}?playsinline=1&rel=0`} style={{ width: '100%', aspectRatio: '16 / 9', border: 0, background: '#000' }} allow="autoplay; encrypted-media; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />;
}
