import type { Metadata } from 'next';
import { getSite } from '@/lib/site';
export const metadata: Metadata = { title: 'Privacy and your data' };
export default async function Privacy() {
  const { settings } = await getSite();
  return (
    <div className="band"><div className="prose">
      <h1>Privacy and your data</h1>
      <p>This page explains what LearnHub keeps about you and why. Rwanda’s Law No. 058/2021 on personal data and privacy applies to it.</p>
      <h2>What we keep</h2><ul><li>Your name, date of birth, identity number, contacts and address</li><li>Your parent or guardian’s name and contacts</li><li>The documents and results you send with your application</li><li>Your payments, attendance, answers, marks and reports</li></ul>
      <h2>Why we keep it</h2><p>To decide on your application, teach you, record your payments and prepare your reports. We do not sell it or use it for advertising.</p>
      <h2>Who can see it</h2><p>Staff of your own school see what their work needs. Your teachers see your marks and attendance, not your identity documents. LearnHub’s administrator can see all records, and every change they make is recorded.</p>
      <h2>Exams with a camera</h2><p>Your browser looks at the camera picture on your own device. No picture or video is sent or stored, and we do not recognise faces. Only short notes are kept, such as “left the camera view”, and a person reviews them before any decision.</p>
      <h2>Live classes</h2><p>Live classes open on a separate video service. We record when you joined and left, for attendance.</p>
      <h2>Your rights</h2><p>You can ask to see, correct or delete your data, or object to how it is used. Some payment and exam records must be kept by law. Write to <a href={`mailto:${settings['institution.email']}`}>{settings['institution.email']}</a>.</p>
    </div></div>
  );
}
