import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from './AuthContext';
import { AUTH_SESSION_KEY, persistSession, readSession } from '../lib/authSession';
import { getFullApiUrl } from '../config';
import { api } from '../lib/marketplaceApi';
import { authReturnTo } from '../lib/authReturnTo';
const old = { id: 42, phoneNumber: 'synthetic-old', name: '舊合成買家' }, next = { id: 43, phoneNumber: 'synthetic-new', name: '新合成賣家' };
const ok = (user: unknown = old) => ({ ok: true, status: 200, json: async () => user });
const fetcher = vi.fn();
function Probe() {
  const auth = useAuth(), route = useLocation();
  return <><p data-testid="identity">{auth.user ? `${auth.user.id}:${auth.user.name}:${auth.token}` : 'signed-out'}</p><p data-testid="route">{route.pathname + route.search}</p><p data-testid="route-key">{route.key}</p>
    <button onClick={() => auth.login('new-fixture', next, '/settings')}>切換帳號</button><button onClick={auth.logout}>測試登出</button><button onClick={() => void auth.refreshUser()}>讀取帳號</button><Link to="/wishes">前往願望</Link></>;
}
const mount = (path = '/settings', strict = false) => {
  const tree = <MemoryRouter initialEntries={[path]}><AuthProvider><Probe /></AuthProvider></MemoryRouter>;
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree);
};
beforeEach(() => { localStorage.clear(); localStorage.setItem('user-locale', 'zh-TW'); fetcher.mockReset().mockResolvedValue(ok()); vi.stubGlobal('fetch', fetcher); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const seed = () => persistSession(localStorage, { token: 'old-fixture', user: old }, getFullApiUrl());
describe('real provider session restoration and isolation', () => {
  it('does not crash or issue authenticated reads on corrupt or partial legacy JSON', () => {
    localStorage.setItem('token', 'fixture'); localStorage.setItem('user', '{broken'); mount();
    expect(screen.getByTestId('identity')).toHaveTextContent('signed-out'); expect(screen.getByText(/無法恢復瀏覽器登入資料/)).toBeInTheDocument(); expect(fetcher).not.toHaveBeenCalled();
  });
  it('migrates valid legacy data after a confirmed identity read without storing extra private fields', async () => {
    localStorage.setItem('token', 'old-fixture'); localStorage.setItem('user', JSON.stringify(old)); fetcher.mockResolvedValue(ok({ ...old, name: '最新確認名稱', apiKey: 'SYNTHETIC_DO_NOT_STORE' })); mount();
    await screen.findByText('42:最新確認名稱:old-fixture'); expect(readSession(localStorage, getFullApiUrl())?.user.name).toBe('最新確認名稱'); expect(localStorage.getItem(AUTH_SESSION_KEY)).not.toContain('DO_NOT_STORE'); expect(localStorage.getItem('token')).toBeNull();
    expect(fetcher).toHaveBeenCalledWith(expect.stringMatching(/\/users\/me$/), expect.objectContaining({ cache: 'no-store', redirect: 'error', headers: { Authorization: 'Bearer old-fixture', 'Content-Type': 'application/json' } }));
  });
  it.each([200, 401])('ignores delayed previous-account HTTP %i after login switches', async status => {
    seed(); let finish!: (value: unknown) => void;
    fetcher.mockImplementation((_url, init) => init.headers.Authorization === 'Bearer old-fixture' ? new Promise(resolve => { finish = resolve; }) : Promise.resolve(ok(next))); mount();
    await waitFor(() => expect(finish).toBeDefined()); fireEvent.click(screen.getByRole('button', { name: '切換帳號' })); await screen.findByText('43:新合成賣家:new-fixture');
    await act(async () => finish(status === 200 ? ok(old) : new Response('{}', { status }))); expect(screen.getByTestId('identity')).toHaveTextContent('43:新合成賣家:new-fixture'); expect(readSession(localStorage, getFullApiUrl())?.user.id).toBe(43); expect(screen.getByTestId('route')).toHaveTextContent('/settings');
  });
  it('does not revive a logged-out account after a delayed response body', async () => {
    seed(); let finish!: (value: unknown) => void; fetcher.mockResolvedValue({ ...ok(), json: () => new Promise(resolve => { finish = resolve; }) }); mount();
    await waitFor(() => expect(finish).toBeDefined()); fireEvent.click(screen.getByRole('button', { name: '測試登出' })); await act(async () => finish(old));
    expect(screen.getByTestId('identity')).toHaveTextContent('signed-out'); expect(readSession(localStorage, getFullApiUrl())).toBeNull();
  });
  it('keeps only the newest same-session profile read when requests return out of order', async () => {
    seed(); const resolutions: ((value: unknown) => void)[] = []; fetcher.mockImplementation(() => new Promise(resolve => resolutions.push(resolve))); mount();
    await waitFor(() => expect(resolutions).toHaveLength(1)); fireEvent.click(screen.getByRole('button', { name: '讀取帳號' })); await waitFor(() => expect(resolutions).toHaveLength(2));
    await act(async () => resolutions[1](ok({ ...old, name: '較新確認' }))); await act(async () => resolutions[0](ok({ ...old, name: '較舊確認' })));
    expect(screen.getByTestId('identity')).toHaveTextContent('較新確認'); expect(readSession(localStorage, getFullApiUrl())?.user.name).toBe('較新確認');
  });
  it('expires only the current session and preserves a validated chat return destination', async () => {
    const room = 'c11fde58-d143-423c-99f1-a13d60068f58'; seed(); localStorage.setItem('pending-fixture', 'KEEP'); fetcher.mockResolvedValue(new Response('{}', { status: 401 })); mount('/chat?room=' + room);
    await waitFor(() => {
      expect(screen.getByTestId('identity')).toHaveTextContent('signed-out');
      expect(screen.getByTestId('route')).toHaveTextContent('/login?next=' + encodeURIComponent('/chat?room=' + room));
    });
    expect(localStorage.getItem('pending-fixture')).toBe('KEEP'); expect(readSession(localStorage, getFullApiUrl())).toBeNull();
  });
  describe.each([401, 404])('stored session expires with HTTP %i on the login page', status => {
    it.each(['/my-listings', '/explore', '/settings', '/chat?room=c11fde58-d143-423c-99f1-a13d60068f58'])
      ('keeps the original destination %s for reauthentication', async destination => {
        seed(); localStorage.setItem('pending-fixture', 'KEEP');
        fetcher.mockResolvedValue(new Response('{}', { status }));
        mount('/login?next=' + encodeURIComponent(destination));
        const initialRouteKey = screen.getByTestId('route-key').textContent;
        await waitFor(() => {
          expect(screen.getByTestId('route-key').textContent).not.toBe(initialRouteKey);
          expect(screen.getByTestId('identity')).toHaveTextContent('signed-out');
          expect(screen.getByTestId('route')).toHaveTextContent('/login?next=' + encodeURIComponent(destination));
        });
        expect(readSession(localStorage, getFullApiUrl())).toBeNull();
        expect(localStorage.getItem('pending-fixture')).toBe('KEEP');
      });
    it.each(['//evil.example', 'https://evil.example/', '/login?next=%2Fexplore', '/chat?room=not-a-room'])
      ('still rejects the unsafe or invalid login destination %s', async destination => {
        seed(); fetcher.mockResolvedValue(new Response('{}', { status }));
        mount('/login?next=' + encodeURIComponent(destination));
        await waitFor(() => expect(screen.getByTestId('route')).toHaveTextContent('/login?next=%2Fdashboard'));
        expect(screen.getByTestId('identity')).toHaveTextContent('signed-out');
      });
  });
  describe.each([401, 404])('a stored sign-in the server answers with HTTP %i', status => {
    const product = 'b13f50fb-f86c-4239-8606-6ce7c422519b';
    it.each([
      '/products/source/' + product, '/products/external/' + product, '/listings/' + product, '/shared-wishes/AbCdEfGhIjKlMnOpQrSt_-', '/explore?q=lamp', '/reset-password?token=synthetic', '/terms', '/no-such-page',
    ])('leaves a visitor on %s, a page a visitor can read', async page => {
        seed(); localStorage.setItem('pending-fixture', 'KEEP'); fetcher.mockResolvedValue(new Response('{}', { status })); mount(page);
        await screen.findByText(/登入已失效，這一頁仍可繼續瀏覽/);
        expect(screen.getByTestId('identity')).toHaveTextContent('signed-out'); expect(screen.getByTestId('route').textContent).toBe(page);
        expect(readSession(localStorage, getFullApiUrl())).toBeNull(); expect(localStorage.getItem('pending-fixture')).toBe('KEEP');
        // Signing in again is offered from where the visitor is, and returns there when the page is one sign-in returns to.
        expect(screen.getByRole('link', { name: '重新登入' })).toHaveAttribute('href', '/login?next=' + encodeURIComponent(authReturnTo(page)));
      });
    it.each([
      '/', '/dashboard', '/wishes', '/wishlists/7', '/users/7/wishlists', '/users/7/storefront', '/explore?source=' + product,
    ])('still sends %s, a page about the account, to sign-in and back', async page => {
        seed(); fetcher.mockResolvedValue(new Response('{}', { status })); mount(page);
        await waitFor(() => expect(screen.getByTestId('route').textContent).toBe('/login?next=' + encodeURIComponent(authReturnTo(page))));
        expect(screen.getByTestId('identity')).toHaveTextContent('signed-out'); expect(screen.getByText(/登入已失效，請重新登入後繼續/)).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: '重新登入' })).not.toBeInTheDocument();
      });
  });
  it('finds an ended sign-in in a browser without AbortSignal.any or AbortSignal.timeout', async () => {
    vi.stubGlobal('AbortSignal', class {});
    seed(); fetcher.mockResolvedValue(new Response('{}', { status: 401 })); mount('/products/source/b13f50fb-f86c-4239-8606-6ce7c422519b');
    await screen.findByText(/登入已失效，這一頁仍可繼續瀏覽/); expect(screen.getByTestId('identity')).toHaveTextContent('signed-out');
  });
  it('stops saying the page can still be read once the visitor moves on to a page about the account', async () => {
    seed(); fetcher.mockResolvedValue(new Response('{}', { status: 401 })); mount('/products/source/b13f50fb-f86c-4239-8606-6ce7c422519b');
    await screen.findByText(/登入已失效，這一頁仍可繼續瀏覽/); fireEvent.click(screen.getByRole('link', { name: '前往願望' }));
    await screen.findByText(/登入已失效，請重新登入後繼續/); expect(screen.queryByText(/這一頁仍可繼續瀏覽/)).not.toBeInTheDocument(); expect(screen.queryByRole('link', { name: '重新登入' })).not.toBeInTheDocument();
  });
  it('says in English that the page can still be read', async () => {
    seed(); localStorage.setItem('user-locale', 'en-US'); fetcher.mockResolvedValue(new Response('{}', { status: 401 })); mount('/listings/b13f50fb-f86c-4239-8606-6ce7c422519b');
    await screen.findByText(/You can keep reading this page/); expect(screen.getByRole('link', { name: 'Sign in again' })).toBeInTheDocument();
  });
  it('keeps an explicit sign-out going to the sign-in page from any page', async () => {
    seed(); mount('/products/source/b13f50fb-f86c-4239-8606-6ce7c422519b'); await waitFor(() => expect(fetcher).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: '測試登出' }));
    await waitFor(() => expect(screen.getByTestId('route').textContent).toBe('/login')); expect(screen.getByTestId('identity')).toHaveTextContent('signed-out');
  });
  it('treats network/server failure as unverified, not as logout or a successful update', async () => {
    seed(); fetcher.mockRejectedValue(new Error('offline')); mount(); await screen.findByText(/目前顯示上次確認內容/); expect(screen.getByTestId('identity')).toHaveTextContent('42:舊合成買家:old-fixture');
    fetcher.mockResolvedValue(ok({ ...old, name: '恢復確認' })); fireEvent.click(screen.getByRole('button', { name: '重新核對帳號' })); await screen.findByText('42:恢復確認:old-fixture'); expect(screen.queryByText(/目前顯示上次確認內容/)).not.toBeInTheDocument();
  });
  it('fails closed instead of binding a valid token response to the wrong cached user', async () => {
    seed(); fetcher.mockResolvedValue(ok(next)); mount(); await screen.findByText('signed-out'); expect(screen.queryByText(/43:新合成/)).not.toBeInTheDocument();
  });
  it('reports cache-write failure without discarding the confirmed fresh profile', async () => {
    seed(); vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('quota'); }); fetcher.mockResolvedValue(ok({ ...old, name: '最新確認' })); mount();
    await screen.findByText('42:最新確認:old-fixture'); expect(screen.getByText(/無法完整保存至瀏覽器/)).toBeInTheDocument();
  });
  it('synchronizes an atomic account change from another tab and ignores previous requests', async () => {
    seed(); let finish!: (value: unknown) => void; fetcher.mockImplementation((_url, init) => init.headers.Authorization === 'Bearer old-fixture' ? new Promise(resolve => { finish = resolve; }) : Promise.resolve(ok(next))); mount();
    await waitFor(() => expect(finish).toBeDefined()); persistSession(localStorage, { token: 'new-fixture', user: next }, getFullApiUrl()); act(() => window.dispatchEvent(new StorageEvent('storage', { key: AUTH_SESSION_KEY })));
    await screen.findByText('43:新合成賣家:new-fixture'); await act(async () => finish(new Response('{}', { status: 401 }))); expect(screen.getByTestId('identity')).toHaveTextContent('43:新合成賣家:new-fixture');
    persistSession(localStorage, null, getFullApiUrl()); act(() => window.dispatchEvent(new StorageEvent('storage', { key: AUTH_SESSION_KEY }))); expect(screen.getByTestId('identity')).toHaveTextContent('signed-out');
  });
  it('cleans up safely through StrictMode mount replay and still accepts fresh identity', async () => {
    seed(); mount('/settings', true); await waitFor(() => expect(fetcher.mock.calls.length).toBeGreaterThanOrEqual(2)); expect(screen.getByTestId('identity')).toHaveTextContent('42:舊合成買家:old-fixture');
    await waitFor(() => expect(localStorage.getItem(AUTH_SESSION_KEY)).not.toBeNull());
  });
  it('rejects malformed fresh account JSON without replacing the current identity', async () => {
    seed(); fetcher.mockResolvedValue(ok({ ...old, id: '42' })); mount(); await screen.findByText(/目前顯示上次確認內容/); expect(readSession(localStorage, getFullApiUrl())?.user.id).toBe(42);
  });
  it('does not restore a cached session for a different API origin', () => {
    persistSession(localStorage, { token: 'wrong-api', user: old }, 'http://different.example/api'); mount(); expect(screen.getByTestId('identity')).toHaveTextContent('signed-out'); expect(fetcher).not.toHaveBeenCalled();
  });
  it('retains the signed-out record when legacy cleanup is unavailable', async () => {
    seed(); localStorage.setItem('token', 'stale'); localStorage.setItem('user', JSON.stringify(old)); mount(); await waitFor(() => expect(fetcher).toHaveBeenCalled());
    vi.spyOn(localStorage, 'removeItem').mockImplementation(() => { throw new Error('denied'); }); fireEvent.click(screen.getByRole('button', { name: '測試登出' }));
    expect(screen.getByTestId('identity')).toHaveTextContent('signed-out'); expect(readSession(localStorage, getFullApiUrl())).toBeNull(); expect(screen.getByText(/部分舊登入資料未能清除/)).toBeInTheDocument();
  });
  it('cannot write fresh profile data after provider unmounts', async () => {
    seed(); let finish!: (value: unknown) => void; fetcher.mockImplementation(() => new Promise(resolve => { finish = resolve; })); const view = mount(); await waitFor(() => expect(finish).toBeDefined());
    const original = localStorage.getItem(AUTH_SESSION_KEY); view.unmount(); await act(async () => finish(ok({ ...old, name: '離頁後回應' }))); expect(localStorage.getItem(AUTH_SESSION_KEY)).toBe(original);
  });
  it('synchronizes a same-account cache event by revalidating against the server', async () => {
    seed(); mount(); await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1)); fetcher.mockResolvedValue(ok({ ...old, name: '伺服器確認' }));
    persistSession(localStorage, { token: 'old-fixture', user: { ...old, name: '另頁暫存' } }, getFullApiUrl()); act(() => window.dispatchEvent(new StorageEvent('storage', { key: AUTH_SESSION_KEY })));
    await screen.findByText('42:伺服器確認:old-fixture'); expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('renders English recovery without translating identity or leaking network diagnostics', async () => {
    seed(); localStorage.setItem('user-locale', 'en-US'); fetcher.mockRejectedValue(new Error('SYNTHETIC_PRIVATE_DIAGNOSTIC')); mount();
    await screen.findByText(/The last verified data is shown/);
    expect(screen.getByTestId('identity')).toHaveTextContent('42:舊合成買家:old-fixture');
    expect(screen.queryByText(/SYNTHETIC_PRIVATE_DIAGNOSTIC/)).not.toBeInTheDocument();
    fetcher.mockResolvedValue(ok({ ...old, name: '原中文名字' })); fireEvent.click(screen.getByRole('button', { name: 'Recheck account' }));
    await screen.findByText('42:原中文名字:old-fixture'); expect(screen.queryByRole('button', { name: 'Recheck account' })).not.toBeInTheDocument();
  });
  it('uses English expiry notices while keeping pending operations for a confirmed current 404', async () => {
    seed(); localStorage.setItem('user-locale', 'en-US'); localStorage.setItem('pending-fixture', 'KEEP'); fetcher.mockResolvedValue(new Response('{}', { status: 404 })); mount();
    await screen.findByText(/Your session has expired/); expect(screen.getByTestId('identity')).toHaveTextContent('signed-out'); expect(localStorage.getItem('pending-fixture')).toBe('KEEP');
  });
  it('falls back to English when reading the locale fails without losing the account', async () => {
    seed(); const read = localStorage.getItem.bind(localStorage);
    vi.spyOn(localStorage, 'getItem').mockImplementation(key => { if (key === 'user-locale') throw new Error('denied'); return read(key); });
    fetcher.mockRejectedValue(new Error('offline')); mount(); await screen.findByRole('button', { name: 'Recheck account' });
    expect(screen.getByTestId('identity')).toHaveTextContent('42:舊合成買家:old-fixture');
  });
  it('keeps the account cooldown isolated from chat and requires a fresh explicit account read after expiry', async () => {
    seed(); localStorage.setItem('user-locale', 'en-US'); localStorage.setItem('pending-fixture', 'KEEP');
    let now = Date.now(); vi.spyOn(Date, 'now').mockImplementation(() => now);
    fetcher.mockResolvedValueOnce(new Response('{"errorCode":"RATE_LIMIT_EXCEEDED","error":"SYNTHETIC_PRIVATE_DIAGNOSTIC"}', { status: 429, headers: { 'Retry-After': '120' } })).mockResolvedValue(ok()); mount();
    await screen.findByText(/Account requests are temporarily limited/);
    fireEvent.click(screen.getByRole('button', { name: 'Recheck account' }));
    await act(async () => { await expect(api('other-fixture', '/users/me')).rejects.toMatchObject({ status: 429, code: 'RATE_LIMIT_COOLDOWN' }); });
    expect(fetcher).toHaveBeenCalledTimes(1); expect(readSession(localStorage, getFullApiUrl())?.user.id).toBe(42); expect(localStorage.getItem('pending-fixture')).toBe('KEEP');
    expect(screen.queryByText(/SYNTHETIC_PRIVATE_DIAGNOSTIC/)).not.toBeInTheDocument();
    now += 120_000; await act(async () => {}); expect(fetcher).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Recheck account' })); await waitFor(() => expect(screen.queryByText(/Account requests are temporarily limited/)).not.toBeInTheDocument()); expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
// Owner rule (Hank, 2026-12-03): the page signed in to replaces the sign-in page, so Back from it returns to the page
// before signing in instead of to the sign-in page (which would only send a signed-in person forward again).
it('signing in replaces the sign-in page in the history', () => {
  function GoBack() { const navigate = useNavigate(); return <button onClick={() => navigate(-1)}>上一頁</button>; }
  render(<MemoryRouter initialEntries={['/explore', '/login?next=%2Fsettings']}><AuthProvider><Probe /><GoBack /></AuthProvider></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: '切換帳號' })); expect(screen.getByTestId('route')).toHaveTextContent('/settings');
  fireEvent.click(screen.getByRole('button', { name: '上一頁' })); expect(screen.getByTestId('route').textContent).toBe('/explore');
});
