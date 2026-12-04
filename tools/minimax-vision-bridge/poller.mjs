import { recognizeImage, recognizeListingImage, recognizeExternalCandidateImage, validExternalImageUrl, safeVisionError, retryFreshPhoto } from './server.mjs';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { workReceipts, workerHeartbeat } from './work-receipts.mjs';
import { QUOTA_PAUSE_MS } from './ai-quota.mjs';
import { deferVisionJob } from './vision-outcome.mjs';

const API = process.env.WISHLIST_MINIMAX_API_URL || 'https://wishlist-app-production.up.railway.app/api';
const token = process.env.WISHLIST_MINIMAX_CALLBACK_TOKEN;
const once = process.argv.includes('--once');
const receipts = workReceipts('wishlist-vision', 'images_recognized');
const heartbeat = workerHeartbeat(fileURLToPath(new URL('./vision-heartbeat.json', import.meta.url)));

if (!token || token.length < 32) throw new Error('WISHLIST_MINIMAX_CALLBACK_TOKEN must be configured locally');
if (!/^https:\/\/[a-z0-9.-]+\/api$/i.test(API)) throw new Error('WISHLIST_MINIMAX_API_URL must be an HTTPS API origin');

async function api(path, init = {}) {
    const response = await fetch(`${API}/internal/minimax-vision${path}`, { ...init, redirect: 'error',
        headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) }, signal: AbortSignal.timeout(20_000) });
    return response;
}

async function cycle() {
    const response = await api('/next');
    await heartbeat.polled(response.status);
    if (response.status === 204) return false;
    if (!response.ok) throw new Error(`POLL_HTTP_${response.status}`);
    const job = await response.json();
    // Old Railway versions omit kind; treat them as the original wish job so
    // the worker can be updated before the backend without interrupting wishes.
    const kind = job.kind ?? 'WISH';
    if (!/^[0-9a-f-]{36}$/.test(job.jobId) || typeof job.imageUrl !== 'string' ||
        !['WISH', 'LISTING_DRAFT', 'EXTERNAL_CANDIDATE'].includes(kind) ||
        (kind === 'EXTERNAL_CANDIDATE' && !validExternalImageUrl(job.imageUrl, job.imageHost))) throw new Error('POLL_BAD_JOB');
    let body;
    try { body = { status: 'COMPLETED', result: kind === 'LISTING_DRAFT'
        ? await retryFreshPhoto(() => recognizeListingImage(job.imageUrl, { authToken: token })) : kind === 'EXTERNAL_CANDIDATE'
            ? await recognizeExternalCandidateImage(job.imageUrl, job.imageHost) : await recognizeImage(job.imageUrl) }; }
    catch (error) {
        const code = safeVisionError(error);
        // launchd may discard stderr. Persist only bounded, sanitized metadata;
        // never retain a signed image URL, prompt, credential, or raw exception.
        await writeFile(new URL('./last-vision-error.json', import.meta.url), JSON.stringify({
            at: new Date().toISOString(), kind, jobId: job.jobId, code,
        }) + '\n', { mode: 0o600 }).catch(() => undefined);
        process.stderr.write(`MiniMax image recognition failed for job ${job.jobId}: ${code}\n`);
        if (code === 'VISION_QUOTA_EXHAUSTED' || code === 'VISION_RATE_LIMITED') {
            // MiniMax refused for capacity: the job goes back to the queue with the cause and the worker waits.
            const cause = code === 'VISION_RATE_LIMITED' ? 'RATE_LIMIT' : 'ALLOWANCE';
            const outcome = await deferVisionJob({ post: () => api(`/${job.jobId}/defer`, { method: 'POST', body: JSON.stringify({ cause }) }).catch(() => null) });
            await heartbeat.paused(code, Date.now() + QUOTA_PAUSE_MS);
            process.stdout.write(`MiniMax vision job ${job.jobId}: ${outcome}\n`);
            return 'PAUSED';
        } else {
            // "image http" makes the monitor name it media_download_failed.
            await heartbeat.failed(code === 'IMAGE_FETCH_FAILED' ? `image http ${code}` : code);
            body = { status: 'FAILED' };
        }
    }
    const delivered = await api(`/${job.jobId}/result`, { method: 'POST', body: JSON.stringify(body) });
    if (delivered.status !== 204) throw new Error(`CALLBACK_HTTP_${delivered.status}`);
    if (body.status === 'COMPLETED') { await receipts.completed(job.jobId); await heartbeat.succeeded(); }
    process.stdout.write(`MiniMax vision job ${job.jobId}: ${body.status}\n`);
    return true;
}

await receipts.start();
do {
    try {
        const worked = await cycle();
        if (once) break;
        if (worked === 'PAUSED') await new Promise(resolve => setTimeout(resolve, QUOTA_PAUSE_MS));
        else if (!worked) await new Promise(resolve => setTimeout(resolve, 3000));
    } catch (error) {
        const reason = /^(?:POLL_HTTP_|CALLBACK_HTTP_)\d{3}$/.test(error?.message || '') || error?.message === 'POLL_BAD_JOB'
            ? error.message : 'POLL_UNAVAILABLE';
        process.stderr.write(`MiniMax pilot poll unavailable: ${reason}\n`);
        await heartbeat.failed(`cycle error: ${reason}`);
        if (once) process.exitCode = 1;
        else await new Promise(resolve => setTimeout(resolve, 10000));
    }
} while (!once);
