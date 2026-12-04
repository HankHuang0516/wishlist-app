// What a seller sees while an AI job waits: how many jobs are ahead, a rough
// wait, and whether the Mac worker is reachable or paused. The worker signals
// live only in this API process; after a restart the first poll (≈3 s) restores
// them, and until then the queue is shown as waiting rather than offline.
export type AiLane = 'vision' | 'marketing';
export type AiQueueState = 'WAITING' | 'WORKING' | 'PAUSED' | 'OFFLINE';
// `since` (PAUSED/OFFLINE only) is when the interruption started, so the page
// can say "19:28 起…" instead of guessing an end time.
export type AiQueueStatus = { state: AiQueueState; ahead: number; etaSeconds: number | null; since: string | null };

const OFFLINE_AFTER_MS = 90_000;
const DEFAULT_MS: Record<AiLane, number> = { vision: 35_000, marketing: 150_000 };
type Signal = { lastPollAt: number; averageMs: number; pausedUntil: number; pausedSince: number };
const fresh = (lane: AiLane): Signal => ({ lastPollAt: 0, averageMs: DEFAULT_MS[lane], pausedUntil: 0, pausedSince: 0 });
const lanes: Record<AiLane, Signal> = { vision: fresh('vision'), marketing: fresh('marketing') };

export function noteWorkerPoll(lane: AiLane, now = Date.now()) { lanes[lane].lastPollAt = now; }
// One finished job's working time nudges the estimate; outliers are ignored.
// A finished job also ends any pause.
export function noteWorkDuration(lane: AiLane, ms: number) {
    lanes[lane].pausedSince = 0;
    if (!Number.isFinite(ms) || ms < 1_000 || ms > 20 * 60_000) return;
    lanes[lane].averageMs = Math.round(lanes[lane].averageMs * 0.7 + ms * 0.3);
}
// The worker deferred a job for lack of generator capacity and retries at
// `untilMs`; 0 lifts the pause while a retry is being worked on (the start of
// the pause is kept until a job actually finishes).
export function noteLanePaused(lane: AiLane, untilMs: number, now = Date.now()) {
    if (untilMs > now && !lanes[lane].pausedSince) lanes[lane].pausedSince = now;
    lanes[lane].pausedUntil = untilMs;
}
export function resetAiQueueSignals() {
    for (const lane of Object.keys(lanes) as AiLane[]) lanes[lane] = fresh(lane);
}

// `ahead` counts waiting jobs created before this one; `startedAt` is the
// claim time of a job that is already being worked on; `pausedAt` marks a
// waiting job the worker already deferred (kept in the database, so it
// survives an API restart).
export function aiQueueStatus(lane: AiLane, job: { status: string; ahead: number; startedAt?: Date | null; pausedAt?: Date | null },
    now = Date.now()): AiQueueStatus {
    const signal = lanes[lane];
    const ahead = Math.max(0, job.ahead);
    if (job.status !== 'PROCESSING' && (signal.pausedUntil > now || job.pausedAt)) {
        const since = signal.pausedSince || job.pausedAt?.getTime() || now;
        return { state: 'PAUSED', ahead, etaSeconds: null, since: new Date(since).toISOString() };
    }
    if (signal.lastPollAt > 0 && now - signal.lastPollAt > OFFLINE_AFTER_MS)
        return { state: 'OFFLINE', ahead, etaSeconds: null, since: new Date(signal.lastPollAt).toISOString() };
    if (job.status === 'PROCESSING') {
        const elapsed = job.startedAt ? now - job.startedAt.getTime() : 0;
        return { state: 'WORKING', ahead: 0, etaSeconds: Math.max(5, Math.round((signal.averageMs - elapsed) / 1000)), since: null };
    }
    return { state: 'WAITING', ahead, etaSeconds: Math.round((ahead + 1) * signal.averageMs / 1000), since: null };
}
