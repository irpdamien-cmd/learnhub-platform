import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Shell } from '@/components/portal/shell';
import './portal.css';

export const metadata: Metadata = { title: 'Portal', robots: { index: false } };
export default function PortalLayout({ children }: { children: ReactNode }) {
  return <Shell>{children}</Shell>;
}
