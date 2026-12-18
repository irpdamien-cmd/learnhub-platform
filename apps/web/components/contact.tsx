'use client';
import { useState } from 'react';
import { Form } from '@/components/ui';
import { api } from '@/lib/api';
export function ContactForm() {
  const [sent, setSent] = useState(false);
  if (sent) return <p className="note good" role="status">We have your message and will reply by email.</p>;
  return <Form button="Send message" run={async (v) => { await api('POST', '/public/contact', v); setSent(true); }} fields={[
    { name: 'name', label: 'Your name', auto: 'name' }, { name: 'email', label: 'Email', type: 'email', auto: 'email' }, { name: 'phone', label: 'Phone', type: 'tel', auto: 'tel', required: false }, { name: 'message', label: 'Message', type: 'textarea' },
  ]} />;
}
