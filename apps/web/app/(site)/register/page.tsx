import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Register } from '@/components/gate';

export const metadata: Metadata = { title: 'Apply' };
export default function Page() {
  return <Suspense><Register /></Suspense>;
}
