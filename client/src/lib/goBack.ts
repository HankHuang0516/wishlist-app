import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { UNSAFE_NavigationContext, useLocation, useNavigate } from 'react-router-dom';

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

/** Panels over a page (篩選, 分類…), each a step of its own at the same address: Back closes the panel and leaves the page as it was,
 *  and closing it takes that same step back, so nothing extra is left in the history. The entry's state names the open panel.
 *  A place inside a panel that covers what was there (a phone's 子分類) is one more step, `inner`: Back shows the panel's first
 *  view again, and closing takes both steps. */
export function useHistoryPanel<T extends string>() {
  const { pathname, search, state } = useLocation(), navigate = useNavigate();
  const at = (state as { panel?: T; inner?: string } | null) ?? {}, panel = at.panel ?? null, inner = panel === null ? null : at.inner ?? null;
  // Where the last step leads, before it has landed, so a second click does not take a second step.
  const heading = useRef({ panel, inner }); useEffect(() => { heading.current = { panel, inner }; }, [panel, inner]);
  function go(next: { panel: T; inner: string | null }) { heading.current = next; navigate(pathname + search, { state: next.inner === null ? { panel: next.panel } : next }); }
  function open(next: T) { if (heading.current.panel !== next) go({ panel: next, inner: null }); }
  function enter(next: string) { const now = heading.current; if (now.panel !== null && now.inner === null) go({ panel: now.panel, inner: next }); }
  /** The panel's own 返回: the same step as the browser's Back. */
  function leaveInner() { const now = heading.current; if (now.inner === null) return; heading.current = { ...now, inner: null }; navigate(-1); }
  function close() { const now = heading.current; if (now.panel === null) return; heading.current = { panel: null, inner: null }; navigate(now.inner === null ? -1 : -2); }
  return { panel, inner, open, enter, leaveInner, close };
}

const leftBehind = new WeakMap<object, { entry: string; value: unknown }>();

/** For a page that should look the same when Back returns to it: what it left at this very history entry the last time it was
 *  shown, or null, and how to leave something (on unmount). Kept in this tab's memory, for the last page left only. Opening the
 *  same address again is a new entry and finds nothing. */
export function useLeftBehind<T>(): [T | null, (value: T | null) => void] {
  const { navigator } = useContext(UNSAFE_NavigationContext), entry = useLocation().key, current = useRef(entry);
  current.current = entry;
  const [found] = useState(() => { const kept = leftBehind.get(navigator); return kept?.entry === entry ? kept.value as T : null; });
  const leave = useCallback((value: T | null) => { if (value === null) leftBehind.delete(navigator); else leftBehind.set(navigator, { entry: current.current, value }); }, [navigator]);
  return [found, leave];
}
