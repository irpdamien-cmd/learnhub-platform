'use client';
import Link from 'next/link';
import { useState } from 'react';
import { type Fee, priceLine } from '@/lib/prices';
import type { Combination } from '@/lib/site';
import { Blocks } from './blocks';

const GROUPS: [name: string, kinds: string[]][] = [['Secondary', ['A_LEVEL', 'TVET', 'O_LEVEL']], ['Professional', ['PROFESSIONAL']], ['Primary', ['PRIMARY']]];
const TYPES: Record<string, string> = { A_LEVEL: 'A-Level combination', TVET: 'TVET trade', O_LEVEL: 'O-Level', PROFESSIONAL: 'Professional course', PRIMARY: 'Primary class' };
const blockSize = (code: string) => (code.length > 3 ? 'clamp(3rem, 5vw, 4.6rem)' : 'clamp(3.7rem, 8vw, 7.2rem)');

export function Finder({ items, fees }: { items: Combination[]; fees: Fee[] }) {
  const [group, setGroup] = useState(0);
  const list = items.filter((x) => GROUPS[group]![1].includes(x.kind));
  const [id, setId] = useState('');
  const c = list.find((x) => x.id === id) ?? list.find((x) => !x.notice) ?? list[0];
  return (
    <>
      <div>
        <h2>Find your course</h2>
        <div className="levels" role="group" aria-label="Choose your level">{GROUPS.map(([name, kinds], i) => items.some((x) => kinds.includes(x.kind)) && <button key={name} type="button" aria-pressed={i === group} onClick={() => setGroup(i)}>{name}</button>)}</div>
        <div className={`codes ${list.some((x) => x.code.length > 5) ? 'long' : ''}`} role="group" aria-label="Choose your course">
          {list.map((x) => <button key={x.id} type="button" aria-pressed={x.id === c?.id} aria-label={`${x.code}: ${x.name}`} onClick={() => setId(x.id)}>{x.code}</button>)}
        </div>
      </div>
      {c && (
        <div className="chosen">
          <Blocks key={c.code} code={c.code} size={blockSize(c.code)} />
          <div className="picked" aria-live="polite">
            <h3>{c.name}</h3>
            <p>{TYPES[c.kind]}{c.months ? `, ${c.months} months` : ''}. {priceLine(fees, c)}</p>
            {c.notice && <p>{c.notice}</p>}
            <Link className="btn hot" href={`/register?course=${c.code}`}>Apply for {c.code}</Link>
          </div>
        </div>
      )}
    </>
  );
}
