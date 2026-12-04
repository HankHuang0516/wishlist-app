// The vision worker's answer to an allowance refusal: put the job back in the server's queue (POST /defer). A server
// error or no answer is asked again a few times; if it never answers, the job's lease runs out and the server returns
// it to the queue by itself, so the job is never failed for a refusal. A server without the route (404) gets the old
// failure result instead.
const ATTEMPTS = 3;

export async function deferVisionJob({ post, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  let response = null;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    response = await post();
    if (response?.status !== undefined && response.status < 500) break;
    if (attempt < ATTEMPTS - 1) await sleep(2000 * (attempt + 1));
  }
  if (response?.status === 204) return 'requeued';
  if (response?.status === 409) return 'lease-lost';
  if (response?.status === 404) return 'old-server';
  return 'left';
}
