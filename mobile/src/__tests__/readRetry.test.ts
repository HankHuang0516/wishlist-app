import { FetchError } from 'expo/src/winter/fetch/FetchErrors';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, createApi } from '../api';
import { cannotConnect, CannotConnect, isGone, keepReading, readAgain, type Get, type Wake } from '../readRetry';

// What the App's own fetch (Expo) really throws without a connection; a browser throws a TypeError.
const offline = () => new FetchError('The network connection was lost.');
const answers = (...list: (unknown | Error)[]) => { const read = vi.fn(async () => { const next = list.length > 1 ? list.shift() : list[0]; if (next instanceof Error) throw next; return next; }); return read; };
function screen() {
  const again = new Set<() => void>(); let shown = true;
  const wake: Wake = { listen: f => { again.add(f); return () => { again.delete(f); }; }, showing: () => shown };
  return { wake, back: () => [...again].forEach(f => f()), hide: () => { shown = false; }, show: () => { shown = true; }, listeners: again };
}
const heard = () => { const log: unknown[] = []; return { log, on: { done: (v: unknown) => log.push(['done', v]), failed: (e: unknown) => log.push(['failed', (e as { status?: number }).status ?? (e as Error).message]), trouble: () => log.push('trouble'), down: () => log.push('down') } }; };
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('no connection', () => {
  // The App's messages are the ones the simulators gave: iOS cut off / no server, Android in airplane mode / cut off.
  it.each([...['UnexpectedException: The network connection was lost. (at ExpoModulesCore/Promise.swift:56)', 'UnexpectedException: Could not connect to the server. (at ExpoModulesCore/Promise.swift:56)',
    'java.net.ConnectException: Failed to connect to /10.0.2.2:18889', 'java.io.IOException: unexpected end of stream on http://10.0.2.2:18889/...'].map(m => new FetchError(m)),
    new TypeError('Failed to fetch')])('is recognised: %s', error => expect(cannotConnect(error)).toBe(true));
  it('is not any other error', () => expect(cannotConnect(new Error('Other product'))).toBe(false));
});
describe('one read', () => {
  it('tries again after a time-out of ten seconds and drops the late answer', async () => {
    let late!: (v: string) => void; const signals: AbortSignal[] = [];
    const read = vi.fn((signal: AbortSignal) => { signals.push(signal); return signals.length === 1 ? new Promise<string>(r => { late = r; }) : Promise.resolve('second'); });
    const result = readAgain(read, new AbortController().signal);
    await pass(9_999); expect(signals[0].aborted).toBe(false);
    await pass(1); expect(signals[0].aborted).toBe(true); late('first');
    await pass(999); expect(read).toHaveBeenCalledTimes(1);
    await pass(1); await expect(result).resolves.toBe('second');
  });
  it.each([502, 503, 504])('tries again after %i', async code => {
    const read = answers(new ApiError(code), 'ok'), result = readAgain(read, new AbortController().signal);
    await pass(1_000); await expect(result).resolves.toBe('ok'); expect(read).toHaveBeenCalledTimes(2);
  });
  it('waits 1, 3 and 8 seconds, then says it cannot connect', async () => {
    const read = answers(offline()), result = readAgain(read, new AbortController().signal).catch(e => e), calls = () => read.mock.calls.length;
    await pass(0); expect(calls()).toBe(1); await pass(999); expect(calls()).toBe(1); await pass(1); expect(calls()).toBe(2);
    await pass(2_999); expect(calls()).toBe(2); await pass(1); expect(calls()).toBe(3);
    await pass(7_999); expect(calls()).toBe(3); await pass(1); expect(calls()).toBe(4);
    expect(await result).toBeInstanceOf(CannotConnect); await pass(60_000); expect(calls()).toBe(4);
  });
  it.each([400, 401, 404, 410, 429, 500])('takes %i as the answer', async code => {
    const read = answers(new ApiError(code)); await expect(readAgain(read, new AbortController().signal)).rejects.toMatchObject({ status: code });
    await pass(60_000); expect(read).toHaveBeenCalledTimes(1);
  });
  it('stops waiting when it is no longer wanted', async () => {
    const wanted = new AbortController(), read = answers(offline()), result = readAgain(read, wanted.signal).catch(e => e);
    await pass(500); wanted.abort(); await result; await pass(60_000); expect(read).toHaveBeenCalledTimes(1);
  });
});

it('only 404 and 410 mean taken down', () => {
  for (const code of [404, 410]) expect(isGone(new ApiError(code))).toBe(true);
  for (const e of [offline(), new CannotConnect(), ...[400, 401, 429, 500, 502, 503, 504].map(c => new ApiError(c))]) expect(isGone(e)).toBe(false);
  expect(cannotConnect(new ApiError(500))).toBe(false);
});

describe('a screen that stays with its read', () => {
  it('goes on every 30 seconds after the tries, and stops once answered', async () => {
    const read = answers(offline(), offline(), offline(), offline(), offline(), 'back'), s = screen(), { log, on } = heard();
    keepReading(get => get(read), on, s.wake);
    await pass(12_000); expect(log).toEqual(['trouble', 'trouble', 'trouble', 'down']);
    await pass(30_000); expect(read).toHaveBeenCalledTimes(5); await pass(30_000);
    expect(log.at(-1)).toEqual(['done', 'back']); expect(s.listeners.size).toBe(0);
    await pass(120_000); s.back(); expect(read).toHaveBeenCalledTimes(6);
  });
  it('tries at once when the connection or the screen is back, and not while hidden', async () => {
    const read = answers(offline(), offline(), offline(), offline(), 'back'), s = screen(), { log, on } = heard();
    keepReading(get => get(read), on, s.wake); await pass(12_000);
    s.hide(); await pass(90_000); expect(read).toHaveBeenCalledTimes(4);
    s.show(); s.back(); await pass(0); expect(log.at(-1)).toEqual(['done', 'back']);
  });
  it('cuts a wait between tries short when the connection is back', async () => {
    const read = answers(offline(), offline(), offline(), 'back'), s = screen(), { log, on } = heard();
    keepReading(get => get(read), on, s.wake); await pass(4_000); s.back(); await pass(0); expect(log.at(-1)).toEqual(['done', 'back']); expect(read).toHaveBeenCalledTimes(4);
  });
  it('says nothing after it was replaced, however late the answer', async () => {
    let answer!: (v: string) => void; const s = screen(), { log, on } = heard();
    const stop = keepReading(get => get(() => new Promise<string>(r => { answer = r; })), on, s.wake);
    await pass(0); stop(); answer('old'); await pass(60_000); expect(log).toEqual([]);
  });
  it('says a server error at once, tries three more times behind it, then leaves it', async () => {
    const read = answers(new ApiError(500)), { log, on } = heard(), tried: boolean[] = [];
    keepReading(get => get(read), { ...on, failed: (e, trying) => { on.failed(e); tried.push(trying); } }, screen().wake);
    await pass(0); expect(log).toEqual([['failed', 500]]); await pass(120_000); expect(read).toHaveBeenCalledTimes(4); expect(tried).toEqual([true, true, true, false]);
  });
  it('takes the good answer behind a server error, and none once stopped', async () => {
    const read = answers(new ApiError(500), 'ok'), { log, on } = heard(); keepReading(get => get(read), on, screen().wake); await pass(1_000); expect(log).toEqual([['failed', 500], ['done', 'ok']]);
    const other = answers(new ApiError(500)), stop = keepReading(get => get(other), heard().on, screen().wake); await pass(0); stop(); await pass(60_000); expect(other).toHaveBeenCalledTimes(1);
  });
  it('reports a refusal once and does not go on', async () => {
    const read = answers(new ApiError(429)), s = screen(), { log, on } = heard();
    keepReading(get => get(read), on, s.wake); await pass(120_000); s.back(); expect(log).toEqual([['failed', 429]]); expect(read).toHaveBeenCalledTimes(1);
  });
  it('keeps the parts of a longer read under the same tries', async () => {
    const first = answers('a'), second = answers(new ApiError(503), 'b'), { log, on } = heard();
    keepReading(async (get: Get) => [await get(first), await get(second)], on, screen().wake); await pass(1_000);
    expect(log).toEqual(['trouble', ['done', ['a', 'b']]]); expect(first).toHaveBeenCalledTimes(1);
  });
});

describe('an answer cut off on its way', () => {
  const cut = () => new Response('{"id":"12', { status: 200 });
  it('is a lost connection for a read, which is made again', async () => {
    const fetch = vi.fn(async () => fetch.mock.calls.length === 1 ? cut() : new Response('{"id":"12"}')); vi.stubGlobal('fetch', fetch);
    const api = createApi('https://wishlist.example', () => null), result = readAgain(signal => api('/discovery', { signal }), new AbortController().signal);
    await pass(1_000); await expect(result).resolves.toEqual({ id: '12' }); expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('leaves a change as it was: no answer to read, and not sent again', async () => {
    const fetch = vi.fn(async () => cut()); vi.stubGlobal('fetch', fetch);
    await expect(createApi('https://wishlist.example', () => null)('/product-interest', { method: 'POST', body: '{}' })).resolves.toBeNull(); expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('leaves an answer that has no body on purpose', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 204 })); await expect(createApi('https://wishlist.example', () => null)('/chat/unread')).resolves.toBeNull();
  });
});

it('a change is sent once, whatever happens to it', async () => {
  for (const failure of [offline(), 502, 503, 504]) for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const fetch = vi.fn(async () => { if (failure instanceof Error) throw failure; return new Response('{}', { status: failure as number }); }); vi.stubGlobal('fetch', fetch);
    await createApi('https://wishlist.example', () => 'fixture')('/product-interest', { method, body: '{}' }).catch(() => undefined);
    await pass(120_000); expect(fetch).toHaveBeenCalledTimes(1);
  }
});
