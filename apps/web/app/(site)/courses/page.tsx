import type { Metadata } from 'next';
import Link from 'next/link';
import { getSite } from '@/lib/site';

export const metadata: Metadata = { title: 'Courses' };

export default async function Courses() {
  const { combinations } = await getSite();
  return (
    <div className="band">
      <h1>Courses</h1>
      <p className="soft mt-2 mb-8 max-w-prose">Every course runs for 12 months. You can study by day, online, at weekends, in the evening or through home outreach.</p>
      {([['A_LEVEL', 'A-Level combinations'], ['TVET', 'TVET trades'], ['O_LEVEL', 'O-Level']] as const).map(([kind, title]) => {
        const list = combinations.filter((c) => c.kind === kind);
        return list.length ? (
          <section key={kind} className="mb-10">
            <h2>{title}</h2>
            {list.map((c) => (
              <article key={c.id} className="course">
                <strong>{c.code}</strong>
                <div className="stack"><h3>{c.name}</h3>{c.notice && <p className="note wait">{c.notice}</p>}{kind === 'TVET' && <p className="soft">Ask us for the list of modules.</p>}</div>
                <Link className="btn quiet" href={`/register?course=${c.code}`}>Apply for {c.code}</Link>
              </article>
            ))}
          </section>
        ) : null;
      })}
    </div>
  );
}
