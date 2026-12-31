import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { ApiError } from './api';
import { isGone, READ_COPY, type Wake } from './readRetry';

/** Tries again at once when the App is in front again or this screen is shown again; a hidden screen does not try at all. */
export function useNativeWake(onScreen: boolean): Wake {
  const shown = useRef(onScreen); shown.current = onScreen;
  const waiting = useRef(new Set<() => void>());
  const [wake] = useState<Wake>(() => {
    const showing = () => shown.current && AppState.currentState === 'active';
    return { showing, listen(again) {
      waiting.current.add(again);
      const subscription = AppState.addEventListener('change', state => { if (state === 'active' && shown.current) again(); });
      return () => { waiting.current.delete(again); subscription.remove(); };
    } };
  });
  useEffect(() => { if (onScreen) for (const again of [...waiting.current]) again(); }, [onScreen]);
  return wake;
}

/** Its own end date has passed: the server's answer itself says it is no longer listed. */
export class ListingEnded extends Error { constructor() { super('Listing ended'); this.name = 'ListingEnded'; } }

/** Why one product did not open. Only the server's own answer may say it was taken down. */
export function openProblem(error: unknown): string {
  if (isGone(error) || error instanceof ListingEnded) return READ_COPY.gone[0];
  if (error instanceof ApiError && (error.status === 401 || error.status === 429)) return error.message;
  return READ_COPY.unreadable[0];
}
