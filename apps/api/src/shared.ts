import cluster from 'node:cluster';

// Several API processes can run side by side. This passes small messages between them.
const listeners = new Map<string, (value: never) => void>();
if (cluster.isWorker) process.on('message', (m: { topic?: string; value?: never }) => { if (m?.topic) listeners.get(m.topic)?.(m.value as never); });

export function share(topic: string, value: unknown = null): void {
  if (cluster.isWorker && process.connected) process.send!({ topic, value });
}
export function onShared<T>(topic: string, listener: (value: T) => void): void {
  listeners.set(topic, listener as (value: never) => void);
}

/** Starts the processes, replaces one that stops, and passes their messages on. Background jobs run in the first only. */
export function startProcesses(count: number): void {
  cluster.schedulingPolicy = cluster.SCHED_RR;
  let stopping = false;
  const start = (n: number) => {
    const child = cluster.fork(n === 0 ? {} : { RUN_WORKER: 'false' });
    child.on('message', (m) => { for (const other of Object.values(cluster.workers ?? {})) if (other && other.id !== child.id && other.isConnected()) other.send(m); });
    child.on('exit', (code) => {
      if (stopping) return;
      console.error(`API process ${n + 1} stopped with code ${code}. Starting it again.`);
      setTimeout(() => start(n), 1000);
    });
  };
  for (let n = 0; n < count; n++) start(n);
  for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => { stopping = true; for (const w of Object.values(cluster.workers ?? {})) w?.process.kill(signal); });
}
