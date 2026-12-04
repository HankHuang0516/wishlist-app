// How the marketing worker settles a job that did not finish (2026-12-04: MiniMax refused every image because the
// purchased credits ran out, and each job failed as FOUR_SCENES_REQUIRED with no alert).
// A credit shortage is reported by MiniMax before anything is generated or charged. The job goes back to the queue
// (POST /defer) and the worker waits CREDIT_PAUSE_MS before asking again, so queued jobs finish by themselves once
// credits are topped up. Every other failure fails the job as before.
export const CREDIT_PAUSE_MS = 5 * 60_000;

export function creditShortage(failedItems) {
  return Array.isArray(failedItems) && failedItems.some(item => {
    const text = String(item?.error_msg ?? '');
    return /credit/i.test(text) && /(at least|top up|insufficient|not enough)/i.test(text);
  });
}

// `post(path)` calls the server for this job's lease and resolves to a Response or null. Returns whether the worker
// should wait (credit shortage) and whether the server took the job back into the queue.
export async function settleUnfinishedJob(reason, { post, heartbeat, now = () => Date.now() }) {
  const shortage = reason === 'GENERATOR_CREDITS_LOW';
  // A server without the defer route answers 404; the job then fails as before.
  const deferred = shortage ? await post('defer') : null;
  const requeued = deferred?.status === 204;
  const response = requeued ? deferred : await post('fail');
  if (shortage) await heartbeat.paused(reason, now() + CREDIT_PAUSE_MS);
  // "image http" makes the monitor name a photo download failure media_download_failed.
  else await heartbeat.failed(reason === 'IMAGE_FETCH_FAILED' ? `image http ${reason}` : reason);
  return { wait: shortage, requeued, status: response?.status ?? null };
}
