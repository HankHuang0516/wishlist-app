import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let publicReadAs: typeof import('./publicRead').publicReadAs;
const fetchMock = vi.fn();
const refused = () => new Response('{"error":"Invalid token","errorCode":"INVALID_TOKEN"}', { status: 401 });
const answer = () => new Response('{"items":["public"]}', { status: 200 });
const sent = (call: number) => fetchMock.mock.calls[call][1] as RequestInit & { headers: Record<string, string> };

// A fresh module each time: marketplaceApi keeps request cooldowns for the life of the page.
beforeEach(async () => { vi.resetModules(); ({ publicReadAs } = await import('./publicRead')); fetchMock.mockReset(); vi.stubGlobal('fetch', fetchMock); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('a public read made on behalf of an account', () => {
  it('is an ordinary public read when nobody is signed in', async () => {
    fetchMock.mockResolvedValue(answer());
    await expect(publicReadAs(null, '/discovery/products/source/a')).resolves.toEqual({ items: ['public'] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sent(0).headers.Authorization).toBeUndefined(); expect(sent(0).credentials).toBe('omit');
  });

  it('carries the account’s sign-in, and is not asked twice when that is accepted', async () => {
    fetchMock.mockResolvedValue(answer());
    await expect(publicReadAs('live-fixture', '/discovery/products/source/a')).resolves.toEqual({ items: ['public'] });
    expect(fetchMock).toHaveBeenCalledTimes(1); expect(sent(0).headers.Authorization).toBe('Bearer live-fixture');
  });

  it('is made again without the sign-in when the server no longer accepts it', async () => {
    fetchMock.mockResolvedValueOnce(refused()).mockResolvedValueOnce(answer());
    await expect(publicReadAs('ended-fixture', '/discovery/products/source/a')).resolves.toEqual({ items: ['public'] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sent(0).headers.Authorization).toBe('Bearer ended-fixture');
    // The second request is a visitor's: no sign-in, no cookies.
    expect(sent(1).headers.Authorization).toBeUndefined(); expect(sent(1).credentials).toBe('omit');
    expect(fetchMock.mock.calls[1][0]).toBe(fetchMock.mock.calls[0][0]);
  });

  it.each([403, 404, 429, 503])('reports HTTP %i as it is, without asking again', async status => {
    fetchMock.mockResolvedValue(new Response('{}', { status }));
    await expect(publicReadAs('live-fixture', '/discovery/products/source/a')).rejects.toMatchObject({ status });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('never repeats a write, and never repeats a read that has been cancelled', async () => {
    fetchMock.mockImplementation(async () => refused());
    await expect(publicReadAs('ended-fixture', '/product-interest/likes', { method: 'POST', body: '{}' })).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const controller = new AbortController();
    fetchMock.mockImplementation(async () => { controller.abort(); return refused(); });
    await expect(publicReadAs('ended-fixture', '/discovery/products/source/a', { signal: controller.signal })).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
