import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Login } from '@/components/gate';
import { getSite } from '@/lib/site';
export const metadata: Metadata = { title: 'Sign in' };
export default async function Page() { const { demo } = await getSite(); return <Suspense><Login demo={demo} /></Suspense>; }
