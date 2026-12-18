import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Reset } from '@/components/gate';

export const metadata: Metadata = { title: 'Choose your password' };
export default function Page() {
  return <Suspense><Reset /></Suspense>;
}
