'use client';
export default function Failed({ reset }: { reset: () => void }) {
  return <main id="main" className="mx-auto grid max-w-xl justify-items-start gap-4 p-6 pt-24"><h1>This page could not load</h1><p>LearnHub may be restarting, or your connection dropped. Your saved work is safe.</p><button className="btn" onClick={reset}>Try again</button></main>;
}
