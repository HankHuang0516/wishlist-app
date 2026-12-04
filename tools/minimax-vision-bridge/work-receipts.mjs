// Anonymous local proof of finished work, read by the MiniMax worker monitor.
// A receipt holds only a one-way job key, the metric and a time: never a job ID, URL, prompt, image or result.
// Nothing here may disturb the job: a failed write stays queued, and the missing heartbeat tells the monitor
// to stop claiming those hours were fully observed.
import { createHash } from 'node:crypto';
import { appendFile, chmod, mkdir, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const HEARTBEAT_MS = 30_000;

export function workReceipts(workerId, metric, { root = join(homedir(), '.local/share/minimax-worker-receipts') } = {}) {
  const dir = join(root, workerId);
  const pending = [];
  let queue = Promise.resolve();
  async function flushAndBeat() {
    try {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await chmod(dir, 0o700);
      while (pending.length) {
        const file = join(dir, `${new Date(pending[0].at).toISOString().slice(0, 10)}.jsonl`);
        await appendFile(file, JSON.stringify(pending[0]) + '\n', { mode: 0o600 });
        pending.shift();
      }
      await writeFile(join(dir, 'alive'), '', { mode: 0o600 });
    } catch { /* retried on the next heartbeat; the stale heartbeat is the signal */ }
  }
  const run = () => (queue = queue.then(flushAndBeat));
  return {
    start() { const timer = setInterval(run, HEARTBEAT_MS); timer.unref(); return run(); },
    completed(jobId) {
      pending.push({ v: 1, key: createHash('sha256').update(`${workerId}:${jobId}`).digest('hex'), metric, at: Date.now() });
      return run();
    },
  };
}

// 2026-12-04: the photo AI failed every job for a while and nothing raised an alarm, because the monitor could only
// see that the process existed. This writes the heartbeat file the monitor already reads for other workers
// (lastPollAt, lastPollStatus, lastItemAt, lastError, lastErrorAt): a recorded error with no later result shows the
// worker as degraded, and the hub raises an alert. Only fixed codes are written, never URLs, prompts or tokens.
export function workerHeartbeat(file, { intervalSeconds = 3, minGapMs = 15_000, now = () => Date.now() } = {}) {
  const state = { pid: process.pid, startedAt: new Date(now()).toISOString(), intervalSeconds,
    lastPollAt: null, lastPollStatus: null, lastItemAt: null, lastError: null, lastErrorAt: null,
    quotaProblem: false, quotaSince: null, nextAttemptAt: null };
  let lastWrite = 0, writes = 0, writing = Promise.resolve();
  const write = force => {
    if (!force && now() - lastWrite < minGapMs) return writing;
    lastWrite = now();
    const body = JSON.stringify(state), temporary = `${file}.${process.pid}.${++writes}.tmp`;
    return (writing = writing.then(() => writeFile(temporary, body, { mode: 0o600 }))
      .then(() => rename(temporary, file)).catch(() => { /* the stale heartbeat is the signal */ }));
  };
  const stampNow = () => new Date(now()).toISOString();
  return {
    state,
    // A poll that reached the server (a job or no job) is 200 for the monitor; anything else is recorded as a poll error.
    polled(status) {
      state.lastPollAt = stampNow(); state.lastPollStatus = status === 204 ? 200 : status;
      if (state.lastPollStatus !== 200) { state.lastError = `pending HTTP ${status}`; state.lastErrorAt = state.lastPollAt; }
      return write(state.lastPollStatus !== 200);
    },
    succeeded() {
      state.lastItemAt = stampNow(); state.quotaProblem = false; state.quotaSince = null; state.nextAttemptAt = null;
      return write(true);
    },
    // The model provider refused for lack of credits: the monitor names this minimax_quota_exhausted and shows
    // when the worker tries again; queued jobs stay on the server until then.
    paused(code, untilMs) {
      state.lastError = String(code).replace(/[^A-Za-z0-9_ :-]/g, '').slice(0, 80); state.lastErrorAt = stampNow();
      if (!state.quotaProblem) state.quotaSince = state.lastErrorAt;
      state.quotaProblem = true; state.nextAttemptAt = new Date(untilMs).toISOString();
      return write(true);
    },
    failed(code) { state.lastError = String(code).replace(/[^A-Za-z0-9_ :-]/g, '').slice(0, 80); state.lastErrorAt = stampNow(); return write(true); },
  };
}
