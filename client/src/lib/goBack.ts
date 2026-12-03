import { useCallback, useContext } from 'react';
import { UNSAFE_NavigationContext, useNavigate } from 'react-router-dom';

/* Owner rule (Hank, 2026-12-03): 「返回是回到上一動 不是跳轉到其他地方」.
 * Back returns the person to exactly the page and state they were on just before: the browser's previous entry.
 * Only when this tab has no earlier page of the app (opened from a link, a bookmark or a new tab) does Back go to the
 * page's parent, replacing the current entry so no extra history entry is added.
 * A back control whose destination varies is labelled just 「返回」/"Back". */

/** Whether the entry before the current one belongs to this app in this tab. */
export function hasInAppPrevious(navigator: unknown): boolean {
  // MemoryRouter: its history counts its own entries.
  const index = (navigator as { index?: unknown } | null)?.index;
  if (typeof index === 'number') return index > 0;
  // BrowserRouter: react-router keeps the entry's position in window.history.state.idx, starting at 0 on the first
  // page this tab opened in the app (a replace keeps the same idx, so a replaced first page is still 0).
  const idx = (window.history.state as { idx?: unknown } | null)?.idx;
  return typeof idx === 'number' && idx > 0;
}

/** Returns a function that goes back one entry, or to `fallback` (replacing this entry) when there is none. */
export function useGoBack(fallback: string) {
  const navigate = useNavigate();
  const { navigator } = useContext(UNSAFE_NavigationContext);
  return useCallback(() => {
    if (hasInAppPrevious(navigator)) navigate(-1);
    else navigate(fallback, { replace: true });
  }, [navigate, navigator, fallback]);
}
