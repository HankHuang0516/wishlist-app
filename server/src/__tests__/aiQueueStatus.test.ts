import { aiLaneNotice, aiQueueStatus, deferCause, noteLanePaused, noteLaneRecovered, noteWorkDuration, noteWorkerPoll, resetAiQueueSignals } from '../lib/aiQueueStatus';

// 2026-12-04: sellers only saw "AI 排隊中" with no idea how long, and a marketing job whose image generator had run
// out of credits failed silently. The queue status names the place in line, a rough wait, and pauses or outages.
const t0 = Date.parse('2026-12-04T11:30:00Z');
beforeEach(() => resetAiQueueSignals());

describe('AI queue status', () => {
    it('counts the jobs ahead and estimates the wait from the typical working time', () => {
        noteWorkerPoll('vision', t0);
        expect(aiQueueStatus('vision', { status: 'PENDING', ahead: 2 }, t0 + 1000))
            .toEqual({ state: 'WAITING', ahead: 2, etaSeconds: 105, since: null, until: null });
        expect(aiQueueStatus('vision', { status: 'PENDING', ahead: 0 }, t0 + 1000)).toMatchObject({ ahead: 0, etaSeconds: 35 });
    });
    it('a job being worked on shows the remaining time, never below a few seconds', () => {
        noteWorkerPoll('marketing', t0);
        const startedAt = new Date(t0 - 60_000);
        expect(aiQueueStatus('marketing', { status: 'PROCESSING', ahead: 3, startedAt }, t0))
            .toEqual({ state: 'WORKING', ahead: 0, etaSeconds: 90, since: null, until: null });
        expect(aiQueueStatus('marketing', { status: 'PROCESSING', ahead: 0, startedAt: new Date(t0 - 148_000) }, t0).etaSeconds).toBe(5);
        // Longer than usual: no estimate rather than "under a minute" for ever.
        expect(aiQueueStatus('marketing', { status: 'PROCESSING', ahead: 0, startedAt: new Date(t0 - 3_600_000) }, t0).etaSeconds).toBeNull();
    });
    it('finished jobs move the estimate; impossible durations are ignored', () => {
        noteWorkDuration('vision', 15_000);
        expect(aiQueueStatus('vision', { status: 'PENDING', ahead: 0 }).etaSeconds).toBe(29);
        noteWorkDuration('vision', 3 * 3_600_000);
        expect(aiQueueStatus('vision', { status: 'PENDING', ahead: 0 }).etaSeconds).toBe(29);
    });
    it('a worker with no call for a while shows as unreachable since its last call; a long job is not mistaken for that', () => {
        noteWorkerPoll('vision', t0);
        expect(aiQueueStatus('vision', { status: 'PENDING', ahead: 1 }, t0 + 179_000).state).toBe('WAITING');
        expect(aiQueueStatus('vision', { status: 'PENDING', ahead: 1 }, t0 + 181_000))
            .toEqual({ state: 'OFFLINE', ahead: 1, etaSeconds: null, since: '2026-12-04T11:30:00.000Z', until: null });
        // Four generated scenes can take ~6 minutes without a call from the marketing worker.
        noteWorkerPoll('marketing', t0);
        expect(aiQueueStatus('marketing', { status: 'PENDING', ahead: 0 }, t0 + 6 * 60_000).state).toBe('WAITING');
        expect(aiQueueStatus('marketing', { status: 'PENDING', ahead: 0 }, t0 + 9 * 60_000).state).toBe('OFFLINE');
        // A claimed job is being worked on; its lease returns it to the queue if the worker is gone.
        expect(aiQueueStatus('marketing', { status: 'PROCESSING', ahead: 0, startedAt: new Date(t0) }, t0 + 9 * 60_000).state).toBe('WORKING');
    });
    it('before the first poll after a restart the queue is waiting, not unreachable', () => {
        expect(aiQueueStatus('vision', { status: 'PENDING', ahead: 0 }, t0).state).toBe('WAITING');
    });
    it('a generator pause keeps its first start until a job finishes', () => {
        noteWorkerPoll('marketing', t0);
        noteLanePaused('marketing', t0 + 360_000, t0);
        expect(aiQueueStatus('marketing', { status: 'PENDING', ahead: 0 }, t0 + 1000))
            .toEqual({ state: 'PAUSED', ahead: 0, etaSeconds: null, since: '2026-12-04T11:30:00.000Z', until: null, cause: 'ALLOWANCE' });
        // The worker retries after five minutes (the pause lifts while it tries), then defers again.
        noteLanePaused('marketing', 0, t0 + 300_000);
        noteLanePaused('marketing', t0 + 660_000, t0 + 301_000);
        expect(aiQueueStatus('marketing', { status: 'PENDING', ahead: 0 }, t0 + 302_000).since).toBe('2026-12-04T11:30:00.000Z');
        // A finished job ends the pause.
        noteLaneRecovered('marketing');
        noteWorkerPoll('marketing', t0 + 700_000);
        expect(aiQueueStatus('marketing', { status: 'PENDING', ahead: 0 }, t0 + 700_000).state).toBe('WAITING');
    });
    it('a job the worker already deferred stays paused after an API restart', () => {
        const pausedAt = new Date(t0 - 120_000);
        expect(aiQueueStatus('marketing', { status: 'PENDING', ahead: 0, pausedAt }, t0))
            .toEqual({ state: 'PAUSED', ahead: 0, etaSeconds: null, since: pausedAt.toISOString(), until: null, cause: 'ALLOWANCE' });
    });
    it('the lane notice tells pages before anything is sent: paused, unreachable, or nothing when running', () => {
        expect(aiLaneNotice('vision', null, t0)).toBeNull();
        noteWorkerPoll('vision', t0);
        expect(aiLaneNotice('vision', null, t0 + 1000)).toBeNull();
        noteLanePaused('vision', t0 + 360_000, t0);
        expect(aiLaneNotice('vision', null, t0 + 1000)).toEqual({ state: 'PAUSED', since: '2026-12-04T11:30:00.000Z', until: null, cause: 'ALLOWANCE' });
        resetAiQueueSignals();
        // After a restart a pause recorded in the database still shows.
        expect(aiLaneNotice('marketing', new Date(t0 - 60_000), t0)).toEqual({ state: 'PAUSED', since: '2026-12-04T11:29:00.000Z', until: null, cause: 'ALLOWANCE' });
        noteWorkerPoll('marketing', t0);
        expect(aiLaneNotice('marketing', null, t0 + 9 * 60_000)).toEqual({ state: 'OFFLINE', since: '2026-12-04T11:30:00.000Z', until: null });
    });
    it('a job and the notice above it say the same thing: a worker that stopped calling is unreachable, whatever was recorded', () => {
        // 2026-12-04 walk: the page said 「22:37 起 AI 辨識滿載」 from a recorded pause while a card below said
        // 「23:02 起連不上 AI 辨識服務」, because only the deferred photo carried the recorded pause.
        const recorded = new Date(t0 - 25 * 60_000);
        noteWorkerPoll('vision', t0);
        noteLanePaused('vision', t0 + 360_000, t0);
        const live = t0 + 60_000;
        expect(aiLaneNotice('vision', recorded, live)).toMatchObject({ state: 'PAUSED', since: '2026-12-04T11:30:00.000Z' });
        expect(aiQueueStatus('vision', { status: 'PENDING', ahead: 1, pausedAt: recorded }, live)).toMatchObject({ state: 'PAUSED', since: '2026-12-04T11:30:00.000Z' });
        // The worker stops calling: past the live pause and the unreachable limit, both say unreachable since its last call.
        const gone = t0 + 7 * 60_000;
        const offline = { state: 'OFFLINE', since: '2026-12-04T11:30:00.000Z', until: null };
        expect(aiLaneNotice('vision', recorded, gone)).toEqual(offline);
        expect(aiQueueStatus('vision', { status: 'PENDING', ahead: 1, pausedAt: recorded }, gone)).toEqual({ ...offline, ahead: 1, etaSeconds: null });
        expect(aiQueueStatus('vision', { status: 'PENDING', ahead: 2 }, gone)).toEqual({ ...offline, ahead: 2, etaSeconds: null });
        // After a restart (no live signal yet) the recorded pause shows on both until the worker calls again.
        resetAiQueueSignals();
        expect(aiLaneNotice('vision', recorded, gone)).toMatchObject({ state: 'PAUSED', since: recorded.toISOString() });
        expect(aiQueueStatus('vision', { status: 'PENDING', ahead: 2, pausedAt: recorded }, gone)).toMatchObject({ state: 'PAUSED', since: recorded.toISOString() });
    });
    it('a finished job ends a pause recorded before it: the jobs deferred earlier are only waiting their turn', () => {
        const recorded = new Date(t0 - 10 * 60_000);
        noteWorkerPoll('vision', t0);
        expect(aiLaneNotice('vision', recorded, t0 + 1000)).toMatchObject({ state: 'PAUSED' });
        noteLaneRecovered('vision', t0 + 2000);
        expect(aiLaneNotice('vision', recorded, t0 + 3000)).toBeNull();
        expect(aiQueueStatus('vision', { status: 'PENDING', ahead: 1, pausedAt: recorded }, t0 + 3000)).toMatchObject({ state: 'WAITING', ahead: 1 });
        // A refusal after the recovery pauses the lane again.
        noteLanePaused('vision', t0 + 400_000, t0 + 40_000);
        expect(aiLaneNotice('vision', recorded, t0 + 41_000)).toMatchObject({ state: 'PAUSED', since: new Date(t0 + 40_000).toISOString() });
    });
    it('a rate-limit pause says so, and a finished job ends a pause at once', () => {
        noteWorkerPoll('vision', t0);
        noteLanePaused('vision', t0 + 360_000, t0, 'RATE_LIMIT');
        expect(aiLaneNotice('vision', null, t0 + 1000)).toMatchObject({ state: 'PAUSED', cause: 'RATE_LIMIT' });
        expect(aiQueueStatus('vision', { status: 'PENDING', ahead: 0 }, t0 + 1000)).toMatchObject({ state: 'PAUSED', cause: 'RATE_LIMIT' });
        noteLaneRecovered('vision');
        expect(aiLaneNotice('vision', null, t0 + 2000)).toBeNull();
    });
    it('a deferral names its cause or nothing; anything else is refused', () => {
        expect(deferCause({})).toBe('ALLOWANCE');
        expect(deferCause(undefined)).toBe('ALLOWANCE');
        expect(deferCause({ cause: 'RATE_LIMIT' })).toBe('RATE_LIMIT');
        expect(deferCause({ cause: 'OTHER' })).toBeNull();
        expect(deferCause({ reason: 'x' })).toBeNull();
        expect(deferCause([])).toBeNull();
    });
});
