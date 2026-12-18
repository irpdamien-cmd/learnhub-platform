'use client';
import Link from 'next/link';
import { useState } from 'react';
import type { Combination } from '@/lib/site';

export function Finder({ items, from }: { items: Combination[]; from: string }) {
  const [id, setId] = useState((items.find((x) => !x.notice) ?? items[0])?.id);
  const c = items.find((x) => x.id === id);
  return (
    <div>
      <div className="codes" role="group" aria-label="Choose your combination">
        {items.map((x) => <button key={x.id} type="button" aria-pressed={x.id === id} aria-label={`${x.code}: ${x.name}`} onClick={() => setId(x.id)}>{x.code}</button>)}
      </div>
      {c && (
        <div className="picked" aria-live="polite">
          <h2>{c.name}</h2>
          <p>{c.kind === 'TVET' ? 'TVET trade' : 'A-Level combination'}, {c.months} months. {from}</p>
          {c.notice && <p>{c.notice}</p>}
          <Link className="btn hot" href={`/register?course=${c.code}`}>Apply for {c.code}</Link>
        </div>
      )}
    </div>
  );
}
