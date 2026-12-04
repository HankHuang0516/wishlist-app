// What a seller sees while an AI job waits: how many jobs are ahead, a rough
// wait, and whether the Mac worker is reachable or paused. The worker signals
// live only in this API process; after a restart the first poll (≈3 s) restores
// them, and until then the queue is shown as waiting rather than offline.
export type AiLane = 'vision' | 'marketing';
export type AiQueueState = 'WAITING' | 'WORKING' | 'PAUSED' | 'OFFLINE';
export type AiQueueStatus = { state: AiQueueState; ahead: number; etaSeconds: number | null };

const OFFLINE_AFTER_MS = 90_000;
const DEFAULT_MS: Record<AiLane, number> = { vision: 35_000, marketing: 150_000 };
const lanes: Record<AiLane, { lastPollAt: number; averageMs: number; pausedUntil: number }> = {
    vision: { lastPollAt: 0, averageMs: DEFAULT_MS.vision, pausedUntil: 0 },
    marketing: { lastPollAt: 0, averageMs: DEFAULT_MS.marketing, pausedUntil: 0 },
};

export function noteWorkerPoll(lane: AiLane, now = Date.now()) { lanes[lane].lastPollAt = now; }
// One finished job's working time nudges the estimate; outliers are ignored.
export function noteWorkDuration(lane: AiLane, ms: number) {
    if (!Number.isFinite(ms) || ms < 1_000 || ms > 20 * 60_000) return;
    lanes[lane].averageMs = Math.round(lanes[lane].averageMs * 0.7 + ms * 0.3);
}
export function noteLanePaused(lane: AiLane, untilMs: number) { lanes[lane].pausedUntil = untilMs; }
export function laneIsPaused(lane: AiLane, now = Date.now()) { return lanes[lane].pausedUntil > now; }
export function resetAiQueueSignals() {
    for (const lane of Object.keys(lanes) as AiLane[])
        lanes[lane] = { lastPollAt: 0, averageMs: DEFAULT_MS[lane], pausedUntil: 0 };
}

// `ahead` counts waiting jobs created before this one; `startedAt` is the
// claim time of a job that is already being worked on; `paused` marks a
// waiting job the worker already deferred (kept in the database, so it
// survives an API restart).
export function aiQueueStatus(lane: AiLane, job: { status: string; ahead: number; startedAt?: Date | null; paused?: boolean },
    now = Date.now()): AiQueueStatus {
    const signal = lanes[lane];
    const ahead = Math.max(0, job.ahead);
    if (job.status !== 'PROCESSING' && (signal.pausedUntil > now || job.paused)) return { state: 'PAUSED', ahead, etaSeconds: null };
    if (signal.lastPollAt > 0 && now - signal.lastPollAt > OFFLINE_AFTER_MS) return { state: 'OFFLINE', ahead, etaSeconds: null };
    if (job.status === 'PROCESSING') {
        const elapsed = job.startedAt ? now - job.startedAt.getTime() : 0;
        return { state: 'WORKING', ahead: 0, etaSeconds: Math.max(5, Math.round((signal.averageMs - elapsed) / 1000)) };
    }
    return { state: 'WAITING', ahead, etaSeconds: Math.round((ahead + 1) * signal.averageMs / 1000) };
}
