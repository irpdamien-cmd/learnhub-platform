import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Forgot } from '@/components/gate';

export const metadata: Metadata = { title: 'Choose a new password' };
export default function Page() {
  return <Suspense><Forgot /></Suspense>;
}
