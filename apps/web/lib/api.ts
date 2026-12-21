'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  readonly fields: Record<string, string>;
  readonly detail: any;
  constructor(status: number, body: any) {
    super(body?.message ?? 'We could not reach LearnHub. Check your connection and try again.');
    this.status = status;
    this.code = body?.code;
    this.fields = Object.fromEntries((body?.fields ?? []).map((f: { path: string; message: string }) => [f.path, f.message]));
    this.detail = body;
  }
}

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  const form = body instanceof FormData;
  try {
    res = await fetch(`/api${path}`, {
      method, credentials: 'same-origin',
      headers: { 'x-learnhub': '1', ...(body !== undefined && !form ? { 'content-type': 'application/json' } : {}) },
      ...(body === undefined ? {} : { body: form ? body : JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError(0, null);
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}

/** Sends one file and reports progress, which fetch cannot do. */
export function upload<T = any>(path: string, file: File, onPercent: (n: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', `/api${path}`);
    x.setRequestHeader('x-learnhub', '1');
    x.responseType = 'json';
    x.upload.onprogress = (e) => { if (e.lengthComputable) onPercent(Math.round((e.loaded / e.total) * 100)); };
    x.onload = () => (x.status < 300 ? resolve(x.response as T) : reject(new ApiError(x.status, x.response)));
    x.onerror = () => reject(new ApiError(0, null));
    const form = new FormData();
    form.append('file', file);
    x.send(form);
  });
}

export interface Query<T> { data: T | undefined; error: ApiError | undefined; reload: () => Promise<void> }

/** Loads a path and keeps the old data on screen while it reloads. */
export function useGet<T = any>(path: string | null): Query<T> {
  const [state, setState] = useState<{ path: string | null; data?: T; error?: ApiError }>({ path: null });
  const latest = useRef(path);
  latest.current = path;
  const reload = useCallback(async () => {
    if (!path) return;
    try {
      const data = await api<T>('GET', path);
      if (latest.current === path) setState({ path, data });
    } catch (error) {
      if (latest.current !== path) return;
      if (error instanceof ApiError && error.status === 401 && location.pathname.startsWith('/portal')) {
        location.href = `/login?next=${encodeURIComponent(location.pathname)}`;
        return;
      }
      setState({ path, error: error as ApiError });
    }
  }, [path]);
  useEffect(() => { void reload(); }, [reload]);
  const fresh = state.path === path;
  return { data: fresh ? state.data : undefined, error: fresh ? state.error : undefined, reload };
}

// ── Words and numbers ──

const date = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kigali', ...o });
const D = date({ day: 'numeric', month: 'short', year: 'numeric' });
const DT = date({ weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const T = date({ hour: '2-digit', minute: '2-digit' });
const DAY = date({ weekday: 'long', day: 'numeric', month: 'long' });
type When = string | Date | null | undefined;
const show = (f: Intl.DateTimeFormat) => (v: When) => (v ? f.format(new Date(v)) : '');
export const fmtDate = show(D);
export const fmtDateTime = show(DT);
export const fmtTime = show(T);
export const fmtDay = show(DAY);
export const money = (n: number) => `${n.toLocaleString('en-US').replace(/,/g, '\u202f')} RWF`;
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kigali' }).format(new Date());
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
export const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

const WORDS: Record<string, string> = {
  MAIN_ADMIN: 'Main Administrator', HEAD_OF_SCHOOL: 'Head teacher', ACCOUNTANT: 'Accountant', STUDENT_AFFAIRS: 'Student Affairs', TEACHER: 'Teacher', STUDENT: 'Student',
  DOCUMENTS_REQUESTED: 'More documents needed', AWAITING_PAYMENT: 'Waiting for payment', PENDING_GRADING: 'Being marked', UNDER_REVIEW: 'Under review', VOIDED: 'Cancelled after review',
  IN_PROGRESS: 'In progress', SUBMITTED: 'Waiting for review', PENDING: 'Waiting', NATIONAL_ID: 'National ID', O_LEVEL_RESULT: 'O-Level results', A_LEVEL_RESULT: 'A-Level results', PASSPORT_PHOTO: 'Passport photo',
  PREVIOUS_ACADEMIC: 'Other school document', HOME_OUTREACH: 'Home outreach', EKASH: 'eKash', MOMO: 'Mobile Money', PROCEDURE: 'Procedure manual', EXAM_PREP: 'Exam preparation', MOCK_NATIONAL: 'Mock national exam', A_LEVEL: 'A-Level', O_LEVEL: 'O-Level', TVET: 'TVET',
  REQUESTED: 'Waiting for the teacher', YOUTUBE: 'YouTube', PRIMARY: 'Primary', PROFESSIONAL: 'Professional',
  OWN: 'LearnHub school', PARTNER: 'Partner school', ONCE: 'Once', PER_TERM: 'Every term', LEFT_FRAME: 'Left the camera view', LEFT_PAGE: 'Left the exam page', POSSIBLE_ASSISTANCE: 'More than one person seen', AFTER_CLOSE: 'After closing',
};
export const word = (key: string | null | undefined) => (key ? (WORDS[key] ?? (key.charAt(0) + key.slice(1).toLowerCase()).replace(/_/g, ' ')) : '');
