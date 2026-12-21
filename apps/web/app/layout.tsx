import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
// Used only on devices without Times New Roman, such as Android phones. It has the same letter widths.
import '@fontsource/tinos/400.css';
import '@fontsource/tinos/400-italic.css';
import '@fontsource/tinos/700.css';
import './globals.css';
import { Toasts } from '@/components/ui';

export const metadata: Metadata = {
  title: { default: 'LearnHub: lessons, exams and teachers for students in Rwanda', template: '%s | LearnHub' },
  description: 'Video lessons, practice exams and teachers for primary and secondary students, private candidates and professionals in Rwanda.',
};
export const viewport: Viewport = { themeColor: '#001f54' };

// Runs before the page is drawn, so a dark screen never flashes white.
const THEME = "try{var t=localStorage.getItem('theme')||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');document.documentElement.dataset.theme=t}catch(e){}";

export default async function Root({ children }: { children: ReactNode }) {
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: THEME }} /></head>
      <body><a href="#main" className="sr-only focus:not-sr-only">Skip to content</a>{children}<Toasts /></body>
    </html>
  );
}
