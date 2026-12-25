import { useCallback, useEffect, useRef, useState } from 'react';
import { forgetAll, keepJson, readJson } from './offline';
import { clearToken, readToken, saveToken } from './session';

/** The address of the LearnHub website. Set it when building the app; see docs/mobile.md. */
export const SERVER = (process.env.EXPO_PUBLIC_SERVER_URL ?? '').replace(/\/$/, '');

export class ApiError extends Error {
  readonly status: number;
  readonly fields: Record<string, string>;
  readonly detail: any;
  constructor(status: number, body: any) {
    const fields = Object.fromEntries((body?.fields ?? []).map((f: { path: string; message: string }) => [f.path, f.message]));
    super(Object.values(fields)[0] as string | undefined ?? body?.message ?? 'We could not reach LearnHub. Check your connection and try again.');
    this.status = status;
    this.fields = fields;
    this.detail = body;
  }
}

let token: string | null = null;
let onSignedOut = () => {};
export const whenSignedOut = (f: () => void) => { onSignedOut = f; };
export const restore = async () => (token = await readToken()) !== null;
export const authHeader = (): Record<string, string> => (token ? { authorization: `Bearer ${token}` } : {});

async function forget() {
  token = null;
  await clearToken();
  // Nothing of one student stays for the next person who uses this phone.
  forgetAll();
  onSignedOut();
}

export async function raw(method: string, path: string, body?: unknown): Promise<Response> {
  const form = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(`${SERVER}${path}`, {
      method, credentials: 'omit', headers: { ...authHeader(), 'x-learnhub': '1', ...(body !== undefined && !form ? { 'content-type': 'application/json' } : {}) },
      ...(body === undefined ? {} : { body: form ? body : JSON.stringify(body) }),
    });
  } catch { throw new ApiError(0, null); }
  if (!res.ok) {
    const error = new ApiError(res.status, await res.json().catch(() => null));
    // A wrong sign-in code or current password is a 401 too, but the person is still signed in.
    if (res.status === 401 && token && !/\/auth\/(mfa\/verify|password)$/.test(path)) await forget();
    throw error;
  }
  return res;
}
export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await raw(method, `/api${path}`, body);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export function base64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

export async function signIn(email: string, password: string) {
  const r = await api('POST', '/auth/login', { email, password, client: 'mobile' });
  token = r.token;
  await saveToken(r.token);
}
export async function signOut() {
  await api('POST', '/auth/logout').catch(() => {});
  await forget();
}

export interface Query<T> { data: T | undefined; error: ApiError | undefined; saved: boolean; reload: () => Promise<void> }

/** Loads a path. With `keep`, the last answer stays on the phone and is shown when there is no connection. */
export function useGet<T = any>(path: string | null, keep = false): Query<T> {
  const [state, setState] = useState<{ path: string | null; data?: T; error?: ApiError; saved?: boolean }>({ path: null });
  const latest = useRef(path);
  latest.current = path;
  const reload = useCallback(async () => {
    if (!path) return;
    try {
      const data = await api<T>('GET', path);
      if (keep) keepJson(path, data);
      if (latest.current === path) setState({ path, data });
    } catch (e) {
      if (latest.current !== path) return;
      const old = keep && (e as ApiError).status === 0 ? readJson<T>(path) : undefined;
      setState(old === undefined ? { path, error: e as ApiError } : { path, data: old, saved: true });
    }
  }, [path, keep]);
  useEffect(() => { void reload(); }, [reload]);
  const fresh = state.path === path;
  return { data: fresh ? state.data : undefined, error: fresh ? state.error : undefined, saved: fresh && !!state.saved, reload };
}

// ── Words, dates and money, always in Kigali time ──

const show = (o: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kigali', ...o });
  return (v: string | null | undefined) => (v ? f.format(new Date(v)) : '');
};
export const fmtDate = show({ day: 'numeric', month: 'short', year: 'numeric' });
export const fmtDateTime = show({ weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const fmtTime = show({ hour: '2-digit', minute: '2-digit' });
export const fmtDay = show({ weekday: 'long', day: 'numeric', month: 'long' });
// Rwanda is two hours ahead of UTC all year.
export const kigaliDay = (v: string | number) => new Date(new Date(v).getTime() + 7_200_000).toISOString().slice(0, 10);
export const today = () => kigaliDay(Date.now());
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const money = (n: number) => `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f')} RWF`;

const WORDS: Record<string, string> = {
  AWAITING_PAYMENT: 'Waiting for payment', PENDING: 'Waiting', SUBMITTED: 'Sent', PENDING_GRADING: 'Being marked', UNDER_REVIEW: 'Under review', VOIDED: 'Cancelled after review', IN_PROGRESS: 'In progress',
  REQUESTED: 'Waiting for the teacher', HELD: 'Held', DECLINED: 'Declined', EXPIRED: 'Not answered in time',
  EKASH: 'eKash', MOMO: 'Mobile Money', EXAM_PREP: 'Exam preparation', MOCK_NATIONAL: 'Mock national exam', OVERDUE: 'Overdue', VERIFIED: 'Confirmed', REJECTED: 'Not confirmed',
};
export const word = (k: string | null | undefined) => (k ? (WORDS[k] ?? (k.charAt(0) + k.slice(1).toLowerCase()).replace(/_/g, ' ')) : '');
