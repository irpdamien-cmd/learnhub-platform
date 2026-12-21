import Link from 'next/link';
import { Finder } from '@/components/finder';
import { HeroVideo } from '@/components/hero-video';
import { getSite } from '@/lib/site';

export default async function Home() {
  const { combinations, fees } = await getSite();
  return (
    <>
      <section className="film">
        <HeroVideo />
        <div className="film-words">
          <h1>Learn anywhere.<br />Sit your exam ready.</h1>
          <p>LearnHub teaches primary and secondary students, private candidates and professionals in Rwanda, with video lessons, notes and teachers who know you.</p>
          <div className="row"><Link className="btn hot" href="/register">Apply to LearnHub</Link><a className="btn glass" href="#combination">Find your course</a></div>
        </div>
      </section>
      <section className="finder" id="combination">
        <Finder items={combinations} fees={fees} />
      </section>
      <section className="band way">
        <div>
          <h2>Every chapter works the same way</h2>
          <dl>
            <div><dt>Watch the video</dt><dd>Your teacher explains the chapter. Stop, go back and watch it again as often as you need.</dd></div>
            <div><dt>Read the notes</dt><dd>The notes, exercises and books of the chapter wait under its video.</dd></div>
            <div><dt>Take the test</dt><dd>Most answers are marked at once. If you miss a topic, LearnHub shows you what to study again.</dd></div>
          </dl>
        </div>
        <div className="pile" aria-hidden="true"><span>Test</span><span>Notes</span><span><b /></span></div>
      </section>
      <section className="band tint">
        <div className="split">
          <div className="prose"><h2>Meet your teachers every month</h2><p>You learn online during the month, then come to the LearnHub office for a day of classes with your teachers and leaders.</p><Link href="/learning">See how you learn</Link></div>
          <div className="prose"><h2>Book a teacher for yourself</h2><p>When a topic stays difficult, book a live session of two hours alone with your teacher. You choose the time, and the teacher confirms it.</p><Link href="/how-to-enrol#sessions">See the price of a session</Link></div>
          <div className="prose"><h2>Pay in parts with eKash</h2><p>A first payment opens your account, and the rest of the term is paid in two more parts. Send it from MTN MoMo or Airtel Money.</p><Link href="/how-to-enrol#pay">See fees and steps</Link></div>
          <div className="prose"><h2>Do you run a private candidate school?</h2><p>Your school can use LearnHub with its own head teacher, classes and reports. Your students’ records stay with your school.</p><Link href="/contact">Write to us about your school</Link></div>
        </div>
      </section>
    </>
  );
}
