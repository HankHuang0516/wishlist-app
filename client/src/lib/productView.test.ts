// 商品瀏覽次數 (board 1447): one anonymous report per shown detail, and none at all when the
// visitor turned usage statistics off.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { reportProductView, useReportProductView } from './productView';

const ID = '0e3c5a56-6d2f-4a0b-9d9b-6d6f1c2b7a11';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('reportProductView', () => {
  it('posts once without credentials', () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('navigator', {});
    reportProductView('source', ID);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain(`/discovery/products/source/${ID}/view`);
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('omit');
    expect(init.headers).toBeUndefined();
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('sends nothing when usage statistics are off', () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('navigator', { doNotTrack: '1' });
    reportProductView('source', ID);
    vi.stubGlobal('navigator', { globalPrivacyControl: true });
    reportProductView('source', ID);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports a shown detail once, and again after it closes and reopens', () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('navigator', {});
    const { rerender } = renderHook(
      ({ shown }: { shown: boolean }) => useReportProductView('source', ID, shown),
      { initialProps: { shown: false } },
    );
    expect(fetchMock).not.toHaveBeenCalled();
    rerender({ shown: true });
    rerender({ shown: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    rerender({ shown: false });
    rerender({ shown: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
