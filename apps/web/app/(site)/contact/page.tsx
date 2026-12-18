import type { Metadata } from 'next';
import { ContactForm } from '@/components/contact';
import { getSite } from '@/lib/site';
export const metadata: Metadata = { title: 'Contact' };
export default async function Contact() {
  const { settings } = await getSite();
  return (
    <div className="band"><h1 className="mb-8">Contact us</h1><div className="split">
      <ContactForm />
      <div className="prose"><h2>Other ways to reach us</h2><p><a href={`mailto:${settings['institution.email']}`}>{settings['institution.email']}</a></p>{settings['institution.phones'].map((p) => <p key={p}><a href={`tel:${p}`}>{p}</a></p>)}<p>{settings['institution.address']}</p></div>
    </div></div>
  );
}
