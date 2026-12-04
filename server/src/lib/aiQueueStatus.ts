// What a seller sees while an AI job waits: how many jobs are ahead, a rough
// wait, and whether the Mac worker is reachable or paused. The worker signals
// live only in this API process; after a restart the first poll (≈3 s) restores
// them, and until then the queue is shown as waiting rather than offline.
export type AiLane = 'vision' | 'marketing';
export type AiQueueState = 'WAITING' | 'WORKING' | 'PAUSED' | 'OFFLINE';
// `since` (PAUSED/OFFLINE only) is when the interruption started, so the page
// can say "19:28 起…" instead of guessing an end time.
// `until` is when the service is known to recover; null when nobody knows (the page then says so instead of guessing).
export type AiQueueStatus = { state: AiQueueState; ahead: number; etaSeconds: number | null; since: string | null; until: string | null };
// A lane-wide notice for pages to show before anything is sent: the AI service is paused (allowance used up) or unreachable.
export type AiLaneNotice = { state: 'PAUSED' | 'OFFLINE'; since: string | null; until: string | null };

// No call from the worker for this long means it is unreachable. A marketing job can run up to ~6 minutes between
// calls (four generated scenes), a photo about a minute.
const OFFLINE_AFTER_MS: Record<AiLane, number> = { vision: 180_000, marketing: 8 * 60_000 };
const DEFAULT_MS: Record<AiLane, number> = { vision: 35_000, marketing: 150_000 };
type Signal = { lastPollAt: number; averageMs: number; pausedUntil: number; pausedSince: number };
const fresh = (lane: AiLane): Signal => ({ lastPollAt: 0, averageMs: DEFAULT_MS[lane], pausedUntil: 0, pausedSince: 0 });
const lanes: Record<AiLane, Signal> = { vision: fresh('vision'), marketing: fresh('marketing') };

// Any call from the worker (asking for work, uploading, reporting) shows it is reachable.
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
// claim time of a job that is already being worked on; `pausedAt` is when the
// generator pause of a deferred job first started (kept in the database, so it
// survives an API restart).
export function aiQueueStatus(lane: AiLane, job: { status: string; ahead: number; startedAt?: Date | null; pausedAt?: Date | null },
    now = Date.now()): AiQueueStatus {
    const signal = lanes[lane];
    const ahead = Math.max(0, job.ahead);
    // A claimed job is being worked on; a lost worker returns it to the queue when its lease runs out.
    if (job.status === 'PROCESSING') {
        const elapsed = job.startedAt ? now - job.startedAt.getTime() : 0;
        // Past the usual time there is no honest estimate any more, so none is given.
        const left = signal.averageMs - elapsed;
        return { state: 'WORKING', ahead: 0, etaSeconds: left > 0 ? Math.max(5, Math.round(left / 1000)) : null, since: null, until: null };
    }
    if (signal.pausedUntil > now || job.pausedAt) {
        const since = job.pausedAt?.getTime() || signal.pausedSince || now;
        return { state: 'PAUSED', ahead, etaSeconds: null, since: new Date(since).toISOString(), until: null };
    }
    if (signal.lastPollAt > 0 && now - signal.lastPollAt > OFFLINE_AFTER_MS[lane])
        return { state: 'OFFLINE', ahead, etaSeconds: null, since: new Date(signal.lastPollAt).toISOString(), until: null };
    return { state: 'WAITING', ahead, etaSeconds: Math.round((ahead + 1) * signal.averageMs / 1000), since: null, until: null };
}

// The lane as a whole. `pausedAt` is the earliest pause still recorded in the database (it survives an API restart).
export function aiLaneNotice(lane: AiLane, pausedAt: Date | null = null, now = Date.now()): AiLaneNotice | null {
    const signal = lanes[lane];
    if (signal.pausedUntil > now || pausedAt) {
        const since = pausedAt?.getTime() || signal.pausedSince || now;
        return { state: 'PAUSED', since: new Date(since).toISOString(), until: null };
    }
    if (signal.lastPollAt > 0 && now - signal.lastPollAt > OFFLINE_AFTER_MS[lane])
        return { state: 'OFFLINE', since: new Date(signal.lastPollAt).toISOString(), until: null };
    return null;
}
