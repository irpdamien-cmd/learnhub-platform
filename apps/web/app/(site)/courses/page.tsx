import type { Metadata } from 'next';
import Link from 'next/link';
import { priceLine } from '@/lib/prices';
import { getSite } from '@/lib/site';

export const metadata: Metadata = { title: 'Courses' };

const GROUPS = [
  ['A_LEVEL', 'A-Level combinations', 'For secondary students and private candidates.'],
  ['TVET', 'TVET trades', 'For secondary students and private candidates. Ask us for the list of modules.'],
  ['O_LEVEL', 'O-Level', 'For secondary students and private candidates.'],
  ['PROFESSIONAL', 'Professional courses', 'For anyone who wants a skill for work. The price depends on the materials, exams and certificates of each course.'],
  ['PRIMARY', 'Primary, P1 to P6', 'Every class has its own video lessons, notes and tests in each subject.'],
] as const;

export default async function Courses() {
  const { combinations, fees } = await getSite();
  return (
    <div className="band">
      <h1>Courses</h1>
      <p className="soft mt-2 mb-8 max-w-prose">You can study by day, online, at weekends, in the evening or through home outreach.</p>
      {GROUPS.map(([kind, title, about]) => {
        const list = combinations.filter((c) => c.kind === kind);
        // One sentence is enough when every course of the group costs the same.
        const prices = list.map((c) => priceLine(fees, c));
        const same = kind !== 'PROFESSIONAL' && prices.every((p) => p === prices[0]);
        return list.length ? (
          <section key={kind} className="mb-10" id={kind.toLowerCase()}>
            <h2>{title}</h2>
            <p className="soft mb-4 max-w-prose">{about} {same && prices[0]}</p>
            {list.map((c, i) => (
              <article key={c.id} className="course">
                <strong className={c.code.length > 6 ? 'small' : ''}>{c.code}</strong>
                <div className="stack"><h3>{c.name}</h3>{!same && <p>{prices[i]}</p>}{(kind === 'PRIMARY' || (kind === 'PROFESSIONAL' && c.subjects.length > 1)) && <p className="soft">{c.subjects.map((s) => s.subject.name.replace(/^P\d /, '')).join(', ')}</p>}{c.notice && <p className="note wait">{c.notice}</p>}</div>
                <Link className="btn quiet" href={`/register?course=${c.code}`}>Apply for {c.code}</Link>
              </article>
            ))}
          </section>
        ) : null;
      })}
    </div>
  );
}
