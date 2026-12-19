'use client';
import Link from 'next/link';
import { useState } from 'react';
import type { Combination } from '@/lib/site';
import { Blocks } from './blocks';

export function Finder({ items, from }: { items: Combination[]; from: string }) {
  const [id, setId] = useState((items.find((x) => !x.notice) ?? items[0])?.id);
  const c = items.find((x) => x.id === id);
  return (
    <>
      <div>
        <h2>Find your combination</h2>
        <div className="codes" role="group" aria-label="Choose your combination">
          {items.map((x) => <button key={x.id} type="button" aria-pressed={x.id === id} aria-label={`${x.code}: ${x.name}`} onClick={() => setId(x.id)}>{x.code}</button>)}
        </div>
      </div>
      {c && (
        <div className="chosen">
          <Blocks key={c.code} code={c.code} size={c.code.length > 3 ? 'clamp(3rem, 5vw, 4.6rem)' : 'clamp(3.7rem, 8vw, 7.2rem)'} />
          <div className="picked" aria-live="polite">
            <h3>{c.name}</h3>
            <p>{c.kind === 'TVET' ? 'TVET trade' : 'A-Level combination'}, {c.months} months. {from}</p>
            {c.notice && <p>{c.notice}</p>}
            <Link className="btn hot" href={`/register?course=${c.code}`}>Apply for {c.code}</Link>
          </div>
        </div>
      )}
    </>
  );
}
