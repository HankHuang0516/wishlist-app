import { useEffect, useRef, useState } from 'react';
import { AppState, Linking } from 'react-native';
import { ApiError } from './api';
import { cannotConnect, isGone, readAgain, READ_COPY, type Wake } from './readRetry';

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

/** 看原文: the product is checked once more, then its own page opens. It stops after the short tries: a browser that opens
 *  minutes after the tap would surprise. */
export async function openOriginal(readUrl: (signal: AbortSignal) => Promise<string>, signal: AbortSignal, say: (text: string) => void): Promise<void> {
  let url: string;
  say('');
  try { url = await readAgain(readUrl, signal, { trouble: () => say(READ_COPY.reconnecting[0]) }); }
  catch (error) { if (!signal.aborted) say(cannotConnect(error) ? '現在連不上，還沒打開原文' : openProblem(error)); return; }
  if (signal.aborted) return;
  say('');
  try { await Linking.openURL(url); } catch { if (!signal.aborted) say('原文現在打不開'); }
}
/** One 看原文 at a time, dropped when the product is left. */
export function useOriginal(shownId: string | undefined) {
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => { current.current?.abort(); current.current = null; }, [shownId]);
  return (readUrl: (signal: AbortSignal) => Promise<string>, say: (text: string) => void) => {
    current.current?.abort(); const mine = current.current = new AbortController();
    return openOriginal(readUrl, mine.signal, say);
  };
}
