import type { Metadata } from 'next';
export const metadata: Metadata = { title: 'How you learn' };
const TOPICS = [
  ['Video lessons', 'Lessons play at a quality that suits your connection, so a slow network does not stop you. Each one names the chapter and what you will be able to do after it.'],
  ['Notes and books', 'Read them in your browser. Some can be downloaded to study without internet.'],
  ['Tests and exams', 'Answers are saved while you type. Most questions are marked at once, and teachers mark the written ones. If you do not pass, you can try three more times.'],
  ['Live classes', 'Join from your timetable. You get an email and a message in your account an hour before the class.'],
  ['Attendance and reports', 'See every class you attended. Your head teacher signs your midterm and end-of-term reports, and you download them as PDF.'],
  ['Exams with a camera', 'Some exams ask for your camera. We ask you first, we store no pictures, and only a person can decide that a rule was broken. If you cannot use a camera, ask your school for another arrangement.'],
] as const;
export default function Learning() {
  return <div className="band"><h1 className="mb-8">How you learn</h1><div className="split">{TOPICS.map(([t, b]) => <section key={t} className="prose"><h2>{t}</h2><p>{b}</p></section>)}</div></div>;
}
