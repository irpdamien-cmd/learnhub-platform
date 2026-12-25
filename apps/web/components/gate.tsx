'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useState } from 'react';
import { api, ApiError, word } from '@/lib/api';
import { onlyFor } from '@/lib/prices';
import { Form, notify } from './ui';
import { Who } from './who';

const PASSWORD_HINT = 'At least 10 characters, with a number or symbol.';
/** Only a path on this site is accepted, so a link cannot send people elsewhere after signing in. */
const safeNext = (next: string | null) => (next && /^\/portal(\/[\w/-]*)?$/.test(next) ? next : '/portal');

export function Login({ demo }: { demo: boolean }) {
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'));
  const [step, setStep] = useState<'password' | 'code' | 'setup'>('password');
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const go = async () => {
    try {
      await api('GET', '/dashboard');
      router.push(next);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : '';
      if (code === 'PASSWORD_CHANGE') router.push(next);
      else if (code === 'MFA_REQUIRED') setStep('code');
      else if (code === 'MFA_SETUP') { setSetup(await api('POST', '/auth/mfa/setup', {})); setStep('setup'); } else throw e;
    }
  };
  const codeForm = <Form key="code" button="Confirm code" run={async (v) => { await api('POST', '/auth/mfa/verify', v); await go(); }} fields={[{ name: 'code', label: '6-digit code', auto: 'one-time-code', hint: 'From your authenticator app.' }]} />;
  if (step === 'code') return <div className="gate"><h1>Enter your sign-in code</h1>{codeForm}</div>;
  if (step === 'setup' && setup) {
    return (
      <div className="gate"><h1>Protect your account</h1><p>Staff accounts need a second step. Scan this square with an authenticator app, such as Google Authenticator, then type the code it shows.</p>
        <div className="justify-self-start rounded-lg bg-white p-3"><QRCodeSVG value={setup.uri} size={190} title="Code for your authenticator app" /></div>
        <p>No camera? Type this key into the app: <strong className="break-all">{setup.secret}</strong></p>{codeForm}
      </div>
    );
  }
  return (
    <div className="gate">
      <h1>Sign in</h1>
      <Form button="Sign in" run={async (v) => { await api('POST', '/auth/login', v); await go(); }} fields={[{ name: 'email', label: 'Email', type: 'email', auto: 'username' }, { name: 'password', label: 'Password', type: 'password', auto: 'current-password' }]} />
      <p className="row"><Link href="/forgot">Forgot your password?</Link><Link href="/register">Create an account</Link></p>
      {demo && (
        <section className="note"><h2>Look around as</h2><p>This demonstration has invented accounts. Choose one to see its portal.</p>
          <div className="row">{['MAIN_ADMIN', 'HEAD_OF_SCHOOL', 'ACCOUNTANT', 'STUDENT_AFFAIRS', 'TEACHER', 'STUDENT'].map((role) => (
            <button key={role} type="button" className="btn quiet" onClick={async () => { try { await api('POST', '/auth/demo', { role }); router.push('/portal'); } catch (e) { notify((e as Error).message, true); } }}>{word(role)}</button>
          ))}</div>
        </section>
      )}
    </div>
  );
}

export function Register() {
  const course = useSearchParams().get('course');
  const [email, setEmail] = useState('');
  const [type, setType] = useState('');
  // A primary or professional course already answers the question.
  useEffect(() => { if (course) void api('GET', '/public/site').then((s) => setType((t) => t || onlyFor(s.combinations.find((c: any) => c.code === course)?.kind) || ''), () => {}); }, [course]);
  if (email) return <div className="gate"><h1>Check your email</h1><p>We sent a link to <strong>{email}</strong>. Open it to confirm your address, then sign in to fill in your application.</p><p className="soft">The link works for 24 hours. Look in your spam folder if you do not see it.</p></div>;
  return (
    <div className="gate"><h1>Create your account</h1><p>You will use it to apply{course ? ` for ${course}` : ''}, pay and learn.</p>
      <Form button="Create account" run={async ({ agree: _, ...v }) => { if (course) sessionStorage.setItem('course', course); await api('POST', '/auth/register', { ...v, learnerType: type }); setEmail(v.email); }} fields={[
        { name: 'fullName', label: 'Full name', auto: 'name', hint: 'The student’s name, as written on the ID or school papers.' }, { name: 'email', label: 'Email', type: 'email', auto: 'email', hint: 'Each student needs a different email. A parent may use their own.' }, { name: 'phone', label: 'Phone', type: 'tel', auto: 'tel' },
        { name: 'password', label: 'Password', type: 'password', auto: 'new-password', hint: PASSWORD_HINT }, { name: 'agree', label: 'I agree that LearnHub may keep and use my data as explained on the privacy page.', type: 'checkbox', required: true },
      ]} before={<Who value={type} onChange={setType} />} />
      <p className="row"><Link href="/privacy">Read the privacy page</Link><Link href="/login">I already have an account</Link></p>
    </div>
  );
}

export function Verify() {
  const token = useSearchParams().get('token');
  const [state, set] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="gate"><h1>Confirm your email</h1>
      {state ? <p className={`note ${state.ok ? 'good' : 'bad'}`} role="status">{state.text}</p> : <button className="btn justify-self-start" disabled={!token} onClick={async () => { try { set({ ok: true, text: (await api('POST', '/auth/verify', { token })).message }); } catch (e) { set({ ok: false, text: (e as Error).message }); } }}>Confirm this address</button>}
      {state?.ok && <Link className="btn justify-self-start" href="/login">Sign in</Link>}
      {state && !state.ok && <p>Register again with the same email to get a new link.</p>}
    </div>
  );
}

export function Forgot() {
  const [sent, setSent] = useState('');
  return <div className="gate"><h1>Choose a new password</h1>{sent ? <p className="note good" role="status">{sent}</p> : <Form button="Send me a link" run={async (v) => setSent((await api('POST', '/auth/forgot', v)).message)} fields={[{ name: 'email', label: 'Email', type: 'email', auto: 'username' }]} />}</div>;
}

export function Reset() {
  const params = useSearchParams();
  const [token, setToken] = useState('');
  const [done, setDone] = useState(false);
  useEffect(() => {
    // Keep the one-time token out of the address bar and browser history.
    const t = params.get('token');
    if (t) { setToken(t); history.replaceState(null, '', '/reset'); }
  }, [params]);
  if (done) return <div className="gate"><h1>Your password is changed</h1><Link className="btn justify-self-start" href="/login">Sign in</Link></div>;
  return <div className="gate"><h1>Choose your password</h1>{token ? <Form button="Save password" run={async (v) => { await api('POST', '/auth/reset', { token, ...v }); setDone(true); }} fields={[{ name: 'password', label: 'New password', type: 'password', auto: 'new-password', hint: PASSWORD_HINT }]} /> : <p>Open the link in your email again, or <Link href="/forgot">ask for a new one</Link>.</p>}</div>;
}
