import type { Metadata } from 'next';
import Link from 'next/link';
import { francs, getSite } from '@/lib/site';

export const metadata: Metadata = { title: 'How to enrol' };

export default async function Enrol() {
  const { fees } = await getSite();
  return (
    <>
      <section className="band">
        <h1 className="mb-8">How to enrol</h1>
        <ol className="steps">
          <li><div><h3>Create your account</h3><p>Use an email address you can open. We send a link to confirm it.</p></div></li>
          <li><div><h3>Fill in the application</h3><p>Tell us about yourself, your parent or guardian, and your past studies. You can stop and continue later.</p></div></li>
          <li><div><h3>Add your documents</h3><p>You need your national ID or passport, a passport photo and your O-Level results. Add your A-Level results if you have them. Clear photos or PDF files are fine.</p></div></li>
          <li><div><h3>Wait for our answer</h3><p>The Student Affairs office checks your documents and emails you the decision.</p></div></li>
          <li><div><h3>Make the first payment</h3><p>Pay with eKash from MTN MoMo or Airtel Money, as explained below, then enter the transaction reference in your account. An accountant confirms it.</p></div></li>
          <li><div><h3>Start learning</h3><p>You receive your student ID, sign the student agreement, and your lessons open.</p></div></li>
        </ol>
        <p className="mt-8"><Link className="btn" href="/register">Create your account</Link></p>
      </section>
      <section className="band tint" id="fees">
        <h2>Fees</h2>
        <div className="split">
          {([['OWN', 'LearnHub school'], ['PARTNER', 'Students of partner schools']] as const).map(([kind, title]) => (
            <div key={kind}><h3 className="mb-2">{title}</h3><ul className="list">{fees.filter((f) => f.schoolKind === kind).map((f) => <li key={f.code}><span>{f.label}</span><strong>{francs(f.amount)} {f.frequency === 'ONCE' ? 'once' : 'each term'}</strong></li>)}</ul></div>
          ))}
        </div>
        <p className="mt-6 max-w-prose">You can pay in parts: 10% within two weeks, 50% by the middle of the term, and everything before the examinations. Partner school fees cover LearnHub only; your school may charge its own fees.</p>
      </section>
      <section className="band" id="pay">
        <h2>How to pay</h2>
        <ol className="numbered max-w-prose">
          <li><span>Press <strong>*182*1*2#</strong> on the phone with your MTN MoMo or Airtel Money.</span></li>
          <li><span>Send the money to the LearnHub bank account. Its number and the name you must see are on your fees page after you sign in.</span></li>
          <li><span>Write your student ID as the reference. For the first payment, use your application number.</span></li>
          <li><span>Enter the transaction reference on your fees page. You receive a receipt when the accountant confirms the payment.</span></li>
        </ol>
      </section>
      <section className="band tint" id="refunds">
        <div className="prose"><h2>Refunds</h2><p>If you withdraw before the course starts, 80% of what you paid may be refunded. After one month of the course, there are no refunds.</p></div>
      </section>
    </>
  );
}
