'use client';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, useGet } from '@/lib/api';
import { Act, Load } from '../ui';

export function Exam({ id }: { id: string }) {
  const q = useGet(`/my/assessments/attempts/${id}`);
  const router = useRouter();
  useEffect(() => { if (q.error?.status === 409) router.replace(`/portal/tests/${id}`); }, [q.error, id, router]);
  return <main id="main" className="exam"><Load q={q}>{(paper) => <Paper paper={paper} />}</Load></main>;
}

function Paper({ paper }: { paper: any }) {
  const router = useRouter();
  const [answers, setAnswers] = useState<Record<string, any>>(paper.answers);
  const [state, setState] = useState<'saved' | 'saving' | 'waiting'>('saved');
  const [warning, setWarning] = useState<string | null>(null);
  // The server's clock decides. Only the difference is taken from this device.
  const [skew] = useState(() => Date.parse(paper.now) - Date.now());
  const [left, setLeft] = useState(() => Date.parse(paper.dueAt) - Date.parse(paper.now));
  const unsaved = useRef<Record<string, any>>({});
  const busy = useRef(false);
  const finished = useRef(false);

  const save = useCallback(async () => {
    if (busy.current || finished.current || !Object.keys(unsaved.current).length) return;
    busy.current = true;
    const batch = unsaved.current;
    unsaved.current = {};
    setState('saving');
    try {
      await api('PUT', `/my/assessments/attempts/${paper.id}/answers`, { answers: batch });
      setState(Object.keys(unsaved.current).length ? 'saving' : 'saved');
    } catch (e) {
      // Newer answers win over the ones that failed to send.
      unsaved.current = { ...batch, ...unsaved.current };
      setState('waiting');
      if (e instanceof ApiError && e.status === 409) { finished.current = true; router.replace(`/portal/tests/${paper.id}`); }
    } finally { busy.current = false; }
  }, [paper.id, router]);

  const submit = useCallback(async () => {
    while (busy.current) await new Promise((r) => setTimeout(r, 100));
    await save();
    if (Object.keys(unsaved.current).length && !finished.current) throw new Error('Your last answers are not saved yet. Check your connection and try again.');
    finished.current = true;
    try {
      await api('POST', `/my/assessments/attempts/${paper.id}/submit`, {});
    } catch (e) { finished.current = false; throw e; }
    router.replace(`/portal/tests/${paper.id}`);
  }, [paper.id, router, save]);

  const signal = useCallback(async (kind: string) => {
    if (!paper.cameraRequired || finished.current) return;
    const r = await api('POST', `/my/assessments/attempts/${paper.id}/integrity`, { kind }).catch(() => null);
    if (r?.warning) setWarning(r.warning);
  }, [paper.cameraRequired, paper.id]);

  useEffect(() => {
    const saver = setInterval(() => void save(), 2000);
    let ended = false;
    const timer = setInterval(() => {
      const ms = Date.parse(paper.dueAt) - (Date.now() + skew);
      setLeft(ms);
      if (ms <= 0 && !ended) { ended = true; void submit().catch(() => { ended = false; }); }
    }, 1000);
    const leave = (e: BeforeUnloadEvent) => { if (Object.keys(unsaved.current).length) e.preventDefault(); };
    const hidden = () => { if (document.hidden) { void save(); void signal('LEFT_PAGE'); } };
    const online = () => { void save(); void signal('NETWORK_INTERRUPTED'); };
    window.addEventListener('beforeunload', leave);
    window.addEventListener('online', online);
    document.addEventListener('visibilitychange', hidden);
    return () => { clearInterval(saver); clearInterval(timer); window.removeEventListener('beforeunload', leave); window.removeEventListener('online', online); document.removeEventListener('visibilitychange', hidden); };
  }, [paper.dueAt, save, signal, skew, submit]);

  const set = (qid: string, value: any) => { setAnswers((a) => ({ ...a, [qid]: value })); unsaved.current[qid] = value; setState('saving'); };
  const s = Math.max(0, Math.ceil(left / 1000));
  const answered = paper.questions.filter((q: any) => { const v = answers[q.id]; return !(v === undefined || v === null || v === '' || (Array.isArray(v) && !v.some(Boolean))); }).length;
  return (
    <>
      <header className="exam-bar">
        <div><strong>{paper.title}</strong><div role="status" className="text-sm">{state === 'waiting' ? 'No connection. Keep going, we save when it returns.' : state === 'saving' ? 'Saving…' : 'Answers saved'}</div></div>
        <time aria-label="Time left">{s >= 3600 ? `${Math.floor(s / 3600)}:` : ''}{String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:{String(s % 60).padStart(2, '0')}</time>
      </header>
      <p className="sr-only" role="alert">{s === 300 ? 'Five minutes left' : s === 60 ? 'One minute left' : ''}</p>
      <h1>{paper.title}</h1>
      {paper.instructions && <p className="whitespace-pre-wrap">{paper.instructions}</p>}
      {paper.questions.map((q: any, i: number) => <Question key={q.id} q={q} n={i + 1} value={answers[q.id]} set={(v) => set(q.id, v)} />)}
      <div className="row justify-between"><p>{answered} of {paper.questions.length} answered</p><Act kind="" label="Send my answers" confirm={answered < paper.questions.length ? `${paper.questions.length - answered} questions have no answer. You cannot change anything after sending.` : 'You cannot change anything after sending.'} run={submit} /></div>
      {paper.cameraRequired && <Camera signal={signal} />}
      {warning && <dialog open className="fixed inset-x-0 top-24 z-30" role="alertdialog" aria-label="Attention"><p className="mb-4">{warning}</p><button className="btn" autoFocus onClick={() => setWarning(null)}>Continue my exam</button></dialog>}
    </>
  );
}

function Question({ q, n, value, set }: { q: any; n: number; value: any; set: (v: any) => void }) {
  const o = q.options;
  const label = `Answer to question ${n}`;
  return (
    <fieldset className="question">
      <legend>{n}. {q.prompt} <span className="soft font-normal">({q.marks} {q.marks === 1 ? 'mark' : 'marks'})</span></legend>
      {q.type === 'MULTIPLE_CHOICE' && o.choices.map((c: any) => <label key={c.id} className="option"><input type="radio" name={q.id} checked={value === c.id} onChange={() => set(c.id)} /><span>{c.text}</span></label>)}
      {q.type === 'TRUE_FALSE' && [true, false].map((v) => <label key={String(v)} className="option"><input type="radio" name={q.id} checked={value === v} onChange={() => set(v)} /><span>{v ? 'True' : 'False'}</span></label>)}
      {q.type === 'MULTI_SELECT' && <><p className="soft">Choose all that are correct.</p>{o.choices.map((c: any) => <label key={c.id} className="option"><input type="checkbox" checked={(value ?? []).includes(c.id)} onChange={(e) => set(e.target.checked ? [...(value ?? []), c.id] : (value ?? []).filter((x: string) => x !== c.id))} /><span>{c.text}</span></label>)}</>}
      {q.type === 'SHORT_ANSWER' && <input aria-label={label} maxLength={300} value={value ?? ''} onChange={(e) => set(e.target.value)} />}
      {q.type === 'NUMERICAL' && <div className="row"><input aria-label={label} inputMode="decimal" className="!w-48" maxLength={40} value={value ?? ''} onChange={(e) => set(e.target.value)} />{o.unit}</div>}
      {q.type === 'FILL_BLANKS' && Array.from({ length: o.count }, (_, i) => <div key={i} className="field"><label>Blank {i + 1}<input maxLength={200} value={value?.[i] ?? ''} onChange={(e) => set(Array.from({ length: o.count }, (_, j) => (j === i ? e.target.value : (value?.[j] ?? ''))))} /></label></div>)}
      {q.type === 'MATCHING' && o.left.map((l: any) => <div key={l.id} className="field"><label>{l.text}<select value={value?.[l.id] ?? ''} onChange={(e) => set({ ...value, [l.id]: e.target.value })}><option value="">Choose the match</option>{o.right.map((r: any) => <option key={r.id} value={r.id}>{r.text}</option>)}</select></label></div>)}
      {q.type === 'ESSAY' && <textarea aria-label={label} rows={9} maxLength={40000} value={value ?? ''} onChange={(e) => set(e.target.value)} />}
    </fieldset>
  );
}

/**
 * Looks at the picture on this device only. Nothing is uploaded except a short signal name.
 * It counts faces where the browser can do that. It never tries to tell who a person is.
 */
function Camera({ signal }: { signal: (kind: string) => Promise<void> }) {
  const video = useRef<HTMLVideoElement>(null);
  const [off, setOff] = useState(false);
  const [tryAgain, setTryAgain] = useState(0);
  useEffect(() => {
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    let closed = false;
    const bad: Record<string, number> = {};
    // A signal is sent only when the same thing is seen three checks in a row, then not again for a minute.
    const seen = (kind: string, yes: boolean) => {
      bad[kind] = yes ? (bad[kind] ?? 0) + 1 : Math.min(0, bad[kind] ?? 0);
      if (bad[kind]! >= 3) { bad[kind] = -12; void signal(kind); }
    };
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240, frameRate: 8 }, audio: false });
      } catch { setOff(true); void signal('CAMERA_DISCONNECTED'); return; }
      if (closed || !video.current) { stream.getTracks().forEach((t) => t.stop()); return; }
      setOff(false);
      video.current.srcObject = stream;
      stream.getVideoTracks()[0]!.addEventListener('ended', () => { setOff(true); void signal('CAMERA_DISCONNECTED'); });
      const Detector = (window as any).FaceDetector;
      const detector = Detector ? new Detector({ fastMode: true, maxDetectedFaces: 3 }) : null;
      const canvas = document.createElement('canvas');
      canvas.width = 32; canvas.height = 24;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      timer = setInterval(async () => {
        const v = video.current;
        if (!v || v.readyState < 2) return;
        ctx.drawImage(v, 0, 0, 32, 24);
        const { data } = ctx.getImageData(0, 0, 32, 24);
        let light = 0;
        for (let i = 0; i < data.length; i += 4) light += (data[i]! + data[i + 1]! + data[i + 2]!) / 3;
        const dark = light / (data.length / 4) < 28;
        seen('POOR_LIGHTING', dark);
        if (!detector || dark) return;
        try {
          const faces = await detector.detect(v);
          seen('LEFT_FRAME', faces.length === 0);
          seen('POSSIBLE_ASSISTANCE', faces.length > 1);
        } catch { /* this browser cannot count faces */ }
      }, 5000);
    })();
    return () => { closed = true; clearInterval(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, [signal, tryAgain]);
  return off
    ? <div className="note wait" role="status"><p>Your camera is not working. This does not count against you. Allow the camera in your browser, then try again.</p><button className="btn quiet" onClick={() => setTryAgain((n) => n + 1)}>Try the camera again</button></div>
    : <video ref={video} className="cam" autoPlay muted playsInline aria-label="Your camera, seen only by you" />;
}
