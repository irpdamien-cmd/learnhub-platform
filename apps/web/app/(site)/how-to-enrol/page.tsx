import type { Metadata } from 'next';
import Link from 'next/link';
import { francs, LEARNERS, often, pricesOf } from '@/lib/prices';
import { getSite } from '@/lib/site';

const PAPERS: Record<string, string> = { NATIONAL_ID: 'national ID or passport', PASSPORT_PHOTO: 'passport photo', O_LEVEL_RESULT: 'S3 (O-Level) result slip', A_LEVEL_RESULT: 'S6 (A-Level) result slip' };

export const metadata: Metadata = { title: 'How to enrol' };

export default async function Enrol() {
  const { fees, settings, combinations } = await getSite();
  const partner = fees.filter((f) => f.schoolKind === 'PARTNER');
  const session = settings['sessions.prices'];
  return (
    <>
      <section className="band">
        <h1 className="mb-8">How to enrol</h1>
        <ol className="steps">
          <li><div><h3>Create your account</h3><p>Say who is joining: a primary student, a secondary student, a private candidate or a professional. Use an email address you can open, and a different one for each student. We send a link to confirm it.</p></div></li>
          <li><div><h3>Fill in the application</h3><p>We ask only what we need from this kind of student. You can stop and continue later.</p></div></li>
          <li><div><h3>Add your documents</h3><p>Clear photos or PDF files are fine. What we need depends on who is joining:</p><ul className="list">{LEARNERS.map(([type, name]) => <li key={type}><strong>{name}</strong><span>{settings['admission.documents'][type].map((d) => PAPERS[d]).join(', ') || 'Nothing'}{type === 'PRIVATE_CANDIDATE' ? ', and your S6 (A-Level) result slip if you finished A-Level' : ''}</span></li>)}</ul><p>For everyone but private candidates, the ID and result slips are optional.</p></div></li>
          <li><div><h3>Wait for our answer</h3><p>The Student Affairs office checks your documents and emails you the decision.</p></div></li>
          <li><div><h3>Make the first payment</h3><p>Pay with eKash from MTN MoMo or Airtel Money, as explained below, then enter the transaction reference in your account. An accountant confirms it.</p></div></li>
          <li><div><h3>Start learning</h3><p>You receive your student ID, sign the student agreement, and your lessons open.</p></div></li>
        </ol>
        <p className="mt-8"><Link className="btn" href="/register">Create your account</Link></p>
      </section>
      <section className="band tint" id="fees">
        <h2>Fees</h2>
        <div className="split">
          {LEARNERS.filter(([type]) => type !== 'PROFESSIONAL').map(([type, name]) => (
            <div key={type}><h3 className="mb-2">{name}s</h3><ul className="list">{pricesOf(fees, type).map((f) => <li key={f.code}><span>{f.label}</span><strong>{often(f)}</strong></li>)}</ul></div>
          ))}
          {partner.length > 0 && <div><h3 className="mb-2">Students of partner schools</h3><ul className="list">{partner.map((f) => <li key={f.code}><span>{f.label}</span><strong>{often(f)}</strong></li>)}</ul></div>}
          <div><h3 className="mb-2">Professional courses</h3><ul className="list">{combinations.filter((c) => c.kind === 'PROFESSIONAL').map((c) => { const list = pricesOf(fees, 'PROFESSIONAL', c.id); return <li key={c.id}><span>{c.name}</span><strong>{list.length ? list.map((f) => `${f.label}: ${often(f)}`).join(', ') : 'Ask us'}</strong></li>; })}</ul></div>
        </div>
        <p className="mt-6 max-w-prose">You can pay in parts: 10% within two weeks, 50% by the middle of the term, and everything before the examinations. Partner school fees cover LearnHub only; your school may charge its own fees. The price of a professional course depends on its materials, exams and certificates. An organisation that gives its own certificate may have its own fees.</p>
      </section>
      <section className="band" id="sessions">
        <h2>Personal live sessions</h2>
        <p className="max-w-prose">Book a live session alone with your teacher. You pay for it apart from your fees, after the teacher confirms the time.</p>
        <ul className="list mt-4 max-w-prose"><li><span>Primary, secondary and private candidates</span><strong>{francs(session.SECONDARY)} for {settings['sessions.block_hours']} hours</strong></li><li><span>Professional courses</span><strong>{francs(session.PROFESSIONAL)} for {settings['sessions.block_hours']} hours</strong></li></ul>
      </section>
      <section className="band tint" id="pay">
        <h2>How to pay</h2>
        <ol className="numbered max-w-prose">
          <li><span>Press <strong>*182*1*2#</strong> on the phone with your MTN MoMo or Airtel Money.</span></li>
          <li><span>Send the money to the LearnHub bank account. Its number and the name you must see are on your fees page after you sign in.</span></li>
          <li><span>Write your student ID as the reference. For the first payment, use your application number.</span></li>
          <li><span>Enter the transaction reference on your fees page. You receive a receipt when the accountant confirms the payment.</span></li>
        </ol>
      </section>
      <section className="band" id="refunds">
        <div className="prose"><h2>Refunds</h2><p>If you withdraw before the course starts, 80% of what you paid may be refunded. After one month of the course, there are no refunds.</p></div>
      </section>
    </>
  );
}
