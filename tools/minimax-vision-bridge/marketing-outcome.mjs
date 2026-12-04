// How the marketing worker settles a job that did not finish (2026-12-04: MiniMax refused every image because the
// purchased credits ran out, and each job failed as FOUR_SCENES_REQUIRED with no alert).
// A credit shortage is reported by MiniMax before anything is generated or charged. The job goes back to the queue
// (POST /defer; the server holds it for five minutes) and the worker waits CREDIT_PAUSE_MS before asking again, so
// queued jobs finish by themselves once credits are topped up. Every other failure fails the job as before.
export const CREDIT_PAUSE_MS = 5 * 60_000;
const DEFER_ATTEMPTS = 3;

// Only a batch MiniMax refused entirely for credits counts: a partial result or a mixed refusal fails as before, so a
// deferred job never regenerates scenes that already succeeded.
export function creditShortage(generated) {
  const failed = generated?.failed_items;
  return Array.isArray(failed) && failed.length > 0 && (!Array.isArray(generated.success_items) || generated.success_items.length === 0) &&
    failed.every(item => {
      const text = String(item?.error_msg ?? '');
      return /credit/i.test(text) && /(at least|top up|insufficient|not enough)/i.test(text);
    });
}

// `post(path)` calls the server for this job's lease and resolves to a Response or null (no answer). Returns whether
// the worker should wait (credit shortage) and what happened to the job.
export async function settleUnfinishedJob(reason, { post, heartbeat, now = () => Date.now(), sleep = ms => new Promise(r => setTimeout(r, ms)) }) {
  let outcome = 'failed', response = null;
  if (reason === 'GENERATOR_CREDITS_LOW') {
    for (let attempt = 0; attempt < DEFER_ATTEMPTS; attempt++) {
      response = await post('defer');
      if (response?.status !== undefined && response.status < 500) break;
      if (attempt < DEFER_ATTEMPTS - 1) await sleep(2000 * (attempt + 1));
    }
    // 204: back in the queue. 409: the lease is gone, the job is no longer ours. No answer: the lease runs out and the
    // server returns the job to the queue by itself; failing it here would end it for good.
    outcome = response?.status === 204 ? 'requeued' : response?.status === 409 ? 'lease-lost' : response?.status === 404 ? 'failed' : 'left';
    // A server without the defer route answers 404; the job then fails as before.
    if (outcome === 'failed') response = await post('fail');
    await heartbeat.paused(reason, now() + CREDIT_PAUSE_MS);
    return { wait: true, outcome, status: response?.status ?? null };
  }
  response = await post('fail');
  // "image http" makes the monitor name a photo download failure media_download_failed.
  await heartbeat.failed(reason === 'IMAGE_FETCH_FAILED' ? `image http ${reason}` : reason);
  return { wait: false, outcome, status: response?.status ?? null };
}
