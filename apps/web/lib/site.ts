import 'server-only';
import { cache } from 'react';

export interface Combination { id: string; code: string; name: string; kind: string; months: number; notice: string | null; subjects: { subject: { name: string } }[] }
export interface Site {
  settings: { 'institution.name': string; 'institution.email': string; 'institution.phones': string[]; 'institution.address': string };
  combinations: Combination[];
  schools: { id: string; name: string; kind: string; district: string | null }[];
  fees: { schoolKind: 'OWN' | 'PARTNER'; code: string; label: string; amount: number; frequency: 'ONCE' | 'PER_TERM' }[];
  demo: boolean;
}

export const getSite = cache(async (): Promise<Site> => {
  const res = await fetch(`${process.env.API_ORIGIN ?? 'http://127.0.0.1:4000'}/api/public/site`, { next: { revalidate: 30 } });
  if (!res.ok) throw new Error('The LearnHub service is not reachable');
  return res.json() as Promise<Site>;
});
export const francs = (n: number) => `${n.toLocaleString('en-US').replace(/,/g, '\u202f')} RWF`;
