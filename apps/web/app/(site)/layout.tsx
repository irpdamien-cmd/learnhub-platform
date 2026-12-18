import Image from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { ThemeButton } from '@/components/theme';
import { getSite } from '@/lib/site';
import './site.css';

const LINKS = [['/courses', 'Courses'], ['/how-to-enrol', 'How to enrol'], ['/learning', 'How you learn'], ['/about', 'About us'], ['/contact', 'Contact']] as const;

export default async function SiteLayout({ children }: { children: ReactNode }) {
  const { settings, demo } = await getSite();
  return (
    <div className="site">
      {demo && <p className="demo-bar">Demonstration copy. The people, dates and results in it are invented.</p>}
      <header className="site-head">
        <Link href="/" className="brand"><Image src="/logo.png" alt="" width={52} height={52} priority /><span>LearnHub</span></Link>
        <nav aria-label="Main">{LINKS.map(([href, label]) => <Link key={href} href={href}>{label}</Link>)}</nav>
        <div className="row"><Link className="btn quiet" href="/login">Sign in</Link><Link className="btn" href="/register">Apply</Link></div>
      </header>
      <main id="main">{children}</main>
      <footer className="site-foot">
        <div><strong>{settings['institution.name']}</strong><p>{settings['institution.address']}</p><p>Learn anywhere, anytime.</p></div>
        <div><a href={`mailto:${settings['institution.email']}`}>{settings['institution.email']}</a>{settings['institution.phones'].map((p) => <a key={p} href={`tel:${p}`}>{p}</a>)}</div>
        <div><Link href="/privacy">Privacy and your data</Link><Link href="/how-to-enrol#refunds">Refunds</Link><ThemeButton /></div>
      </footer>
    </div>
  );
}
