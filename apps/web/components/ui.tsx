'use client';
import { Fragment, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { ApiError, type Query, word } from '@/lib/api';

// ── Messages at the bottom of the screen ──

let push: (m: { text: string; bad: boolean }) => void = () => {};
export const notify = (text: string, bad = false) => push({ text, bad });
export function Toasts() {
  const [m, set] = useState<{ text: string; bad: boolean } | null>(null);
  useEffect(() => { push = set; }, []);
  useEffect(() => {
    if (!m) return;
    const t = setTimeout(() => set(null), m.bad ? 9000 : 4000);
    return () => clearTimeout(t);
  }, [m]);
  return <div aria-live="polite" role="status" className="toasts">{m && <p className={m.bad ? 'toast bad' : 'toast'}>{m.text}</p>}</div>;
}

// ── Loading, errors and empty lists ──

export function Load<T>({ q, children, empty }: { q: Query<T>; children: (data: T) => ReactNode; empty?: string }) {
  if (q.error && q.data === undefined) return <div className="note bad" role="alert"><p>{q.error.message}</p><button className="btn quiet" onClick={() => void q.reload()}>Try again</button></div>;
  if (q.data === undefined) return <p className="loading" role="status">Loading…</p>;
  if (empty && Array.isArray(q.data) && q.data.length === 0) return <p className="empty">{empty}</p>;
  return <>{children(q.data)}</>;
}

export function Page({ title, intro, actions, children }: { title: string; intro?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  useEffect(() => { document.title = `${title} | LearnHub`; }, [title]);
  return <div className="page"><header className="page-head"><div><h1>{title}</h1>{intro && <p>{intro}</p>}</div>{actions && <div className="row">{actions}</div>}</header>{children}</div>;
}
export function Panel({ title, actions, children }: { title?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return <section className="panel">{(title || actions) && <header><h2>{title}</h2>{actions && <div className="row">{actions}</div>}</header>}{children}</section>;
}

const TONES: Record<string, string> = {
  ACTIVE: 'good', ADMITTED: 'good', APPROVED: 'good', VERIFIED: 'good', ACCEPTED: 'good', PAID: 'good', GRADED: 'good', PRESENT: 'good', HELD: 'good', READY: 'good', COMPLETED: 'good', SENT: 'good',
  REJECTED: 'bad', OVERDUE: 'bad', SUSPENDED: 'bad', ABSENT: 'bad', FAILED: 'bad', VOIDED: 'bad', CANCELLED: 'bad', DECLINED: 'bad',
  REQUESTED: 'wait', SUBMITTED: 'wait', PENDING: 'wait', AWAITING_PAYMENT: 'wait', DOCUMENTS_REQUESTED: 'wait', UNDER_REVIEW: 'wait', LATE: 'wait', PENDING_GRADING: 'wait', QUEUED: 'wait', PROCESSING: 'wait',
};
export function Tag({ is, children }: { is?: string | null; children?: ReactNode }) {
  return <span className={`tag ${TONES[is ?? ''] ?? ''}`}>{children ?? word(is)}</span>;
}

export function Table({ head, rows, empty, caption }: { head: string[]; rows: ReactNode[][]; empty: string; caption: string }) {
  if (!rows.length) return <p className="empty">{empty}</p>;
  return (
    <div className="scroll" tabIndex={0} role="region" aria-label={caption}>
      <table><caption className="sr-only">{caption}</caption>
        <thead><tr>{head.map((h, i) => <th key={i} scope="col">{h || <span className="sr-only">Actions</span>}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} data-label={head[j]}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

/** Plain bars with the figure written on each one. */
export function Bars({ items, format = String, label }: { items: [string, number][]; format?: (n: number) => string; label: string }) {
  const max = Math.max(1, ...items.map(([, n]) => n));
  if (!items.length) return <p className="empty">Nothing recorded yet.</p>;
  return <dl className="bars" aria-label={label}>{items.map(([k, n]) => <div key={k}><dt>{k}</dt><dd><i style={{ width: `${Math.max(0.5, (n / max) * 100)}%` }} /><span>{format(n)}</span></dd></div>)}</dl>;
}
export function Facts({ items }: { items: [string, ReactNode][] }) {
  return <dl className="facts">{items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v === null || v === undefined || v === '' ? 'Not given' : v}</dd></div>)}</dl>;
}

// ── Forms ──

export interface Field {
  name: string; label: string;
  type?: 'text' | 'email' | 'tel' | 'password' | 'number' | 'date' | 'time' | 'datetime-local' | 'textarea' | 'select' | 'checkbox' | 'file';
  options?: [value: string, label: string][]; required?: boolean; hint?: ReactNode; auto?: string; accept?: string; step?: string; min?: string | number; max?: string | number; wide?: boolean;
}

export function Input({ f, value, onChange, error }: { f: Field; value?: any; onChange?: (v: any) => void; error?: string | undefined }) {
  const id = useId();
  const required = f.required !== false && f.type !== 'checkbox';
  const shared = {
    id, name: f.name, required, 'aria-invalid': !!error || undefined, 'aria-describedby': error || f.hint ? `${id}-d` : undefined, autoComplete: f.auto,
    ...(onChange ? { value: value ?? '', onChange: (e: any) => onChange(e.target.value) } : { defaultValue: value }),
  };
  const note = (error || f.hint) && <small id={`${id}-d`} className={error ? 'bad' : ''}>{error ?? f.hint}</small>;
  if (f.type === 'checkbox') {
    return <div className={`field check ${f.wide ? 'wide' : ''}`}><label htmlFor={id}><input id={id} name={f.name} type="checkbox" required={f.required} {...(onChange ? { checked: !!value, onChange: (e) => onChange(e.target.checked) } : { defaultChecked: !!value })} /><span>{f.label}</span></label>{note}</div>;
  }
  return (
    <div className={`field ${f.wide || f.type === 'textarea' ? 'wide' : ''}`}>
      <label htmlFor={id}>{f.label}{!required && <em> (optional)</em>}</label>
      {f.type === 'textarea' ? <textarea rows={4} {...shared} />
        : f.type === 'select' ? <select {...shared} defaultValue={value ?? ''}>{required ? <option value="" disabled>Choose</option> : <option value="">None</option>}{f.options?.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        : f.type === 'file' ? <input id={id} name={f.name} type="file" required={required} accept={f.accept} aria-describedby={shared['aria-describedby']} />
        : <input type={f.type ?? 'text'} step={f.step} min={f.min} max={f.max} {...shared} />}
      {note}
    </div>
  );
}

/**
 * A complete form: labels, server messages beside each field, and one button.
 * Values arrive typed: numbers as numbers, empty optional fields left out, files as File.
 */
export function Form({ fields, button, run, done, initial = {}, children, before, className = '' }: {
  fields: Field[]; button: string; run: (values: any) => Promise<unknown>; done?: string; initial?: Record<string, any>; children?: ReactNode; before?: ReactNode; className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  // A new round puts every field back to its start. The browser's own reset would pick the first choice of each list.
  const [round, setRound] = useState(0);
  const ref = useRef<HTMLFormElement>(null);
  // Messages about something that is not a field on this form are shown at the top.
  const other = error ? Object.entries(error.fields).filter(([k]) => !fields.some((f) => f.name === k)).map(([, m]) => m) : [];
  return (
    <form ref={ref} className={`form ${className}`} onSubmit={async (e) => {
      e.preventDefault();
      const data = new FormData(e.currentTarget);
      const values: Record<string, unknown> = {};
      for (const f of fields) {
        const v = data.get(f.name);
        if (f.type === 'checkbox') values[f.name] = v !== null;
        else if (f.type === 'file') { if (v instanceof File && v.size) values[f.name] = v; }
        else if (v === null || v === '') continue;
        else values[f.name] = f.type === 'number' ? Number(v) : v;
      }
      setBusy(true);
      setError(null);
      try {
        await run(values);
        if (done) { notify(done); setRound((n) => n + 1); }
      } catch (err) {
        setError(err instanceof ApiError ? err : new ApiError(0, { message: String(err) }));
        requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>('[aria-invalid],[role=alert]')?.focus());
      } finally { setBusy(false); }
    }}>
      {error && <div className="note bad wide" role="alert" tabIndex={-1}>{other.length > 0 ? other.map((m) => <p key={m}>{m}</p>) : <p>{error.message}</p>}{error.detail?.problems && <ul>{error.detail.problems.map((p: string) => <li key={p}>{p}</li>)}</ul>}{error.detail?.conflicts?.length > 1 && <ul>{error.detail.conflicts.slice(1, 6).map((p: string) => <li key={p}>{p}</li>)}</ul>}</div>}
      {before}
      {fields.map((f) => <Input key={`${round}-${f.name}`} f={f} value={initial[f.name]} error={error?.fields[f.name]} />)}
      <Fragment key={round}>{children}</Fragment>
      <div className="wide"><button className="btn" disabled={busy}>{busy ? 'Please wait…' : button}</button></div>
    </form>
  );
}

/** A button that asks first when the action matters, and can ask for a written reason. */
export function Act({ label, run, ask, confirm, kind = 'quiet', done }: {
  label: string; run: (text: string) => Promise<unknown>; ask?: string; confirm?: string; kind?: '' | 'quiet' | 'danger'; done?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const go = async (text: string) => {
    setBusy(true);
    setError('');
    try {
      await run(text);
      dialog.current?.close();
      if (done) notify(done);
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      if (dialog.current?.open) setError(m); else notify(m, true);
    } finally { setBusy(false); }
  };
  const asks = !!(ask || confirm);
  return (
    <>
      <button type="button" className={`btn ${kind}`} disabled={busy} onClick={() => (asks ? dialog.current?.showModal() : void go(''))}>{label}</button>
      {asks && (
        <dialog ref={dialog} aria-labelledby={id}>
          <form onSubmit={(e) => { e.preventDefault(); void go(String(new FormData(e.currentTarget).get('text') ?? '')); }}>
            <h2 id={id}>{label}</h2>
            {confirm && <p>{confirm}</p>}
            {ask && <div className="field"><label htmlFor={`${id}t`}>{ask}</label><textarea id={`${id}t`} name="text" required rows={3} /></div>}
            {error && <p className="note bad" role="alert">{error}</p>}
            <div className="row"><button className={`btn ${kind === 'quiet' ? '' : kind}`} disabled={busy}>{label}</button><button type="button" className="btn quiet" onClick={() => dialog.current?.close()}>Go back</button></div>
          </form>
        </dialog>
      )}
    </>
  );
}

/** Opens a form in a window. */
export function Pop({ label, title, children, kind = '' }: { label: string; title?: string; kind?: '' | 'quiet'; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { if (open) ref.current?.showModal(); }, [open]);
  return (
    <>
      <button type="button" className={`btn ${kind}`} onClick={() => setOpen(true)}>{label}</button>
      {open && <dialog ref={ref} aria-labelledby={id} onClose={() => setOpen(false)} className="big"><div className="dialog-head"><h2 id={id}>{title ?? label}</h2><button type="button" className="btn quiet" onClick={() => ref.current?.close()}>Close</button></div>{children(() => ref.current?.close())}</dialog>}
    </>
  );
}

export function Tabs({ items, value, onChange, label }: { items: [string, string][]; value: string; onChange: (v: string) => void; label: string }) {
  return <div className="tabs" role="group" aria-label={label}>{items.map(([v, l]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{l}</button>)}</div>;
}
