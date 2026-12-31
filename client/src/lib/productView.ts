import { useEffect, useRef } from 'react';
import { API_URL } from '../config';
import { analyticsDisabled } from './analyticsPrivacy';

/**
 * 商品瀏覽次數 (board 1447): tell the server once that this product's detail was opened. Sent only
 * after the detail is on screen, never for a preload or a background read, and not at all when the
 * visitor turned usage statistics off (analyticsPrivacy.ts). No account credential rides along and
 * nothing is shown back; a failure is silent and never blocks the page.
 */
export function reportProductView(kind: string, id: string): void {
  if (analyticsDisabled()) return;
  try {
    void fetch(`${API_URL}/discovery/products/${kind}/${id}/view`, {
      method: 'POST', credentials: 'omit', keepalive: true, signal: AbortSignal.timeout(10_000),
    }).catch(() => { /* Counting never blocks the product itself. */ });
  } catch { /* Same. */ }
}

/** Report one open when the detail becomes visible; closing and reopening counts again. */
export function useReportProductView(kind: string | undefined, id: string | undefined, shown: boolean): void {
  const sent = useRef<string | null>(null);
  useEffect(() => {
    if (!shown || !kind || !id) { sent.current = null; return; }
    const key = `${kind}:${id}`;
    if (sent.current === key) return;
    sent.current = key;
    reportProductView(kind, id);
  }, [kind, id, shown]);
}
