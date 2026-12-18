import Link from 'next/link';
import { Finder } from '@/components/finder';
import { francs, getSite } from '@/lib/site';

export default async function Home() {
  const { combinations, fees } = await getSite();
  const term = fees.find((f) => f.schoolKind === 'OWN' && f.code === 'TERM');
  return (
    <>
      <section className="hero">
        <div>
          <h1>Find your combination. Sit your exam ready.</h1>
          <p>LearnHub teaches private candidates for Rwanda’s national examinations, with lessons, practice exams and teachers on your phone or computer.</p>
        </div>
        <Finder items={combinations} from={term ? `${francs(term.amount)} each term at the LearnHub school.` : ''} />
      </section>
      <section className="band">
        <h2>What happens after you join</h2>
        <div className="split">
          <div className="prose"><h3>You see your own subjects</h3><p>Your library holds only the lessons of your combination. A head teacher checks each one before it reaches you.</p></div>
          <div className="prose"><h3>You practise and see where you are weak</h3><p>Tests are marked as soon as you submit. If you miss a topic, LearnHub shows you which lesson to study before you try again.</p></div>
          <div className="prose"><h3>You meet your teachers</h3><p>Join live classes on your timetable. A reminder reaches you an hour before each one.</p></div>
        </div>
      </section>
      <section className="band tint">
        <div className="split">
          <div className="prose"><h2>Pay in parts</h2><p>A first payment opens your account. The rest of the term is paid in two more parts, and your balance is always on your page.</p><Link href="/how-to-enrol">See fees and steps</Link></div>
          <div className="prose"><h2>Do you run a private candidate school?</h2><p>Your school can use LearnHub with its own head teacher, classes and reports. Your students’ records stay with your school.</p><Link href="/contact">Write to us about your school</Link></div>
        </div>
      </section>
    </>
  );
}
