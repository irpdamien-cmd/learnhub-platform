import { useEffect } from 'react';
import { api, fmtDateTime, useGet } from '../api';
import { Card, Load, Screen, T, Tag } from '../ui';

export default function Messages() {
  const q = useGet('/notifications');
  const unread = q.data?.unread;
  useEffect(() => { if (unread) void api('POST', '/notifications/read').catch(() => {}); }, [unread]);
  return <Screen reload={q.reload}><Load q={q}>{(d) => d.items.length ? d.items.map((m: any) => <Card key={m.id}><T kind="bold">{m.title}</T>{!m.readAt && <Tag>New</Tag>}<T>{m.body}</T><T kind="soft">{fmtDateTime(m.createdAt)}</T></Card>) : <T kind="soft">You have no messages.</T>}</Load></Screen>;
}
