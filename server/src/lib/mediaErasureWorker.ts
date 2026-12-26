import { drainMediaErasureTasks } from './accountErasure';
import { checkOldPhotos } from './oldPhotoCleanup';

/** One bounded drain per worker at a time; database row locks coordinate hosts.
 * Stop only prevents future cycles, never claims cancellation of an active one.
 */
export function startMediaErasureWorker(
    run: () => Promise<unknown> = () => drainMediaErasureTasks(),
    report: () => void = () => console.error('Private photo erasure retry unavailable; identities and paths withheld'),
    every = 30000,
) {
    let running = false, stopped = false;
    async function cycle() {
        if (stopped || running) return;
        running = true;
        try { await run(); } catch { report(); } finally { running = false; }
    }
    const timer = setInterval(() => void cycle(), every);
    timer.unref();
    void cycle();
    return () => { stopped = true; clearInterval(timer); };
}

/** Old profile and wish photos: looks every hour, and checkOldPhotos itself keeps to a small number a day. */
export const startOldPhotoWorker = () => startMediaErasureWorker(() => checkOldPhotos(),
    () => console.error('Old photo check unavailable; identities and paths withheld'), 60 * 60_000);
