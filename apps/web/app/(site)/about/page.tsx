import type { Metadata } from 'next';
export const metadata: Metadata = { title: 'About us' };
export default function About() {
  return (
    <div className="band"><div className="prose">
      <h1>About LearnHub</h1>
      <p>LearnHub Ltd is a Rwandan education company based in Kicukiro, Kigali. It began as an answer to a simple need: people who want to study, but cannot sit in a classroom every day.</p>
      <p>We teach primary and secondary students, coach private candidates for the national examinations, and give professional courses, online and in person.</p>
      <h2>Our mission</h2><p>To give students, professionals and innovators flexible learning of good quality, with modern technology and professional coaching.</p>
      <h2>Our vision</h2><p>To become the learning platform Rwanda trusts most, known across Africa for education built on technology, integrity and growth.</p>
      <h2>What we value</h2><ul><li>Excellence in everything we teach</li><li>Integrity, through openness and fair rules</li><li>Innovation that makes learning easier to reach</li><li>Empowerment, so learners lead their own progress</li><li>Inclusion, because everyone deserves the chance to learn</li></ul>
    </div></div>
  );
}
