import { useEffect, useState } from 'react';
import { api } from './marketplaceApi';
import { parseAiStatus, type AiFeature, type AiNotice } from '../../../mobile/shared/aiQueueCopy';

// `loaded`: the first read has finished (answered or failed), so a button can wait for it instead of being pressable
// before the notice could appear.
export type AiStatus = Record<AiFeature, AiNotice | null> & { loaded: boolean };
const EMPTY: AiStatus = { wishPhoto: null, listingPhoto: null, marketing: null, loaded: false };

// Whether the AI behind a feature is paused (allowance used up) or unreachable, read when the page shows and every
// 30 s so the notice appears before anything is pressed. A failed read keeps what was known; an older server shows
// nothing.
export function useAiStatus(token: string | null | undefined, enabled = true): AiStatus {
  const [status, setStatus] = useState<AiStatus>(EMPTY);
  useEffect(() => {
    if (!token || !enabled) return;
    let active = true;
    const read = () => api<unknown>(token, '/ai/status').then(value => { if (active) setStatus({ ...parseAiStatus(value), loaded: true }); })
      .catch(() => { if (active) setStatus(old => old.loaded ? old : { ...old, loaded: true }); });
    void read();
    const timer = window.setInterval(read, 30_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [token, enabled]);
  return status;
}
