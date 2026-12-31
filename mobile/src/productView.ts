import { useEffect, useRef } from 'react';

/**
 * 商品瀏覽次數 (board 1447): tell the server once that this product's detail was opened, after it is
 * on screen. No account credential rides along and nothing is shown back; a failure is silent and
 * never blocks the product. The store version already installed does not send this and reads the
 * same responses as before.
 */
export function reportProductView(apiUrl: string, kind: string, id: string): void {
  const base = apiUrl.replace(/\/$/, '').replace(/\/api$/, '');
  try {
    void fetch(`${base}/api/discovery/products/${kind}/${id}/view`, { method: 'POST' })
      .catch(() => { /* Counting never blocks the product itself. */ });
  } catch { /* Same. */ }
}

/** Report one open when the detail is shown; closing and reopening counts again. */
export function useReportProductView(apiUrl: string, kind: string, id: string, shown = true): void {
  const sent = useRef<string | null>(null);
  useEffect(() => {
    if (!shown) { sent.current = null; return; }
    const key = `${kind}:${id}`;
    if (sent.current === key) return;
    sent.current = key;
    reportProductView(apiUrl, kind, id);
  }, [apiUrl, kind, id, shown]);
}
