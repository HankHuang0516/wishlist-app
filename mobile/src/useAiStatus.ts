import { useEffect, useState } from 'react';
import type { createApi } from './api';
import { parseAiStatus, type AiFeature, type AiNotice } from './aiQueueCopy';

export type AiStatus = Record<AiFeature, AiNotice | null>;
const EMPTY: AiStatus = { wishPhoto: null, listingPhoto: null, marketing: null };

// Whether the AI behind a feature is paused (allowance used up) or unreachable, read when the screen shows and every
// 30 s so the notice appears before anything is pressed. A failed read keeps what was known; an older server (404)
// shows nothing.
export function useAiStatus(api: ReturnType<typeof createApi>, enabled = true): AiStatus {
  const [status, setStatus] = useState<AiStatus>(EMPTY);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const read = () => api<unknown>('/ai/status').then(value => { if (active) setStatus(parseAiStatus(value)); }).catch(() => undefined);
    void read();
    const timer = setInterval(read, 30_000);
    return () => { active = false; clearInterval(timer); };
  }, [api, enabled]);
  return status;
}
