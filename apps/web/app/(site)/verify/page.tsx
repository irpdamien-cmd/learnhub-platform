import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Verify } from '@/components/gate';

export const metadata: Metadata = { title: 'Confirm your email' };
export default function Page() {
  return <Suspense><Verify /></Suspense>;
}
