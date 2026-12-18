import Link from 'next/link';
export default function NotFound() {
  return <main id="main" className="mx-auto grid max-w-xl justify-items-start gap-4 p-6 pt-24"><h1>There is no page at this address</h1><p>Check the link, or start again from the home page.</p><Link className="btn" href="/">Go to the home page</Link></main>;
}
