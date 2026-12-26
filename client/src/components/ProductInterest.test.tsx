import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { AuthContext } from '../context/AuthContext';
import { useInterestOperation } from '../lib/useInterestOperation';
import ProductInterest, { ProductInterestProvider } from './ProductInterest';

vi.mock('../lib/useInterestOperation', async original => { const module = await original<typeof import('../lib/useInterestOperation')>(); return { ...module, useInterestOperation: vi.fn(module.useInterestOperation) }; });

/* The counts under a product are public. A browser that holds a sign-in asks for them with it, to learn the
 * account's own like as well; when the server no longer accepts that sign-in, the counts are still there to be read.
 */
const id = 'ab427730-60af-40c4-b568-37170d93e605', key = 'source:' + id;
const member = { token: 'fixture', user: { id: 42, phoneNumber: 'synthetic' }, isAuthenticated: true, login: vi.fn(), logout: vi.fn(), refreshUser: vi.fn() };
const counts = { capturedAt: '2026-11-10T00:00:00Z', windowDays: 7, items: [{ productKey: key, canLike: true, likedCount: 3, inquiringCount: 2, inquiryKind: 'PROXY', own: null }] };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });

let asked: { path: string; signedIn: boolean }[], accepted: boolean;
beforeEach(() => {
  localStorage.clear(); localStorage.setItem('user-locale', 'zh-TW'); asked = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(String(input), window.location.origin), signedIn = new Headers(init?.headers).has('Authorization');
    if (!url.pathname.endsWith('/product-interest')) return json({ errorCode: 'NOT_FOUND' }, 404);
    asked.push({ path: url.pathname.replace(/^.*\/api(?=\/)/, '') + url.search, signedIn });
    return signedIn && !accepted ? json({ error: 'Invalid token', errorCode: 'INVALID_TOKEN' }, 401) : json(counts);
  });
});
afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); });

const show = () => render(<MemoryRouter><AuthContext.Provider value={member}><ProductInterestProvider>
  <ProductInterest kind="source" id={id} readOnly />
</ProductInterestProvider></AuthContext.Provider></MemoryRouter>);
const read = '/product-interest?keys=' + encodeURIComponent(key);

describe('the interest counts of a product, in a browser that holds a sign-in', () => {
  it('are asked for once, with the sign-in, while the server accepts it', async () => {
    accepted = true; show();
    expect(await screen.findByText('2 人代問中')).toBeInTheDocument(); expect(screen.getByText('3 人喜歡')).toBeInTheDocument();
    expect(asked).toEqual([{ path: read, signedIn: true }]);
  });

  it('are read as a visitor reads them once the server no longer accepts the sign-in', async () => {
    accepted = false; show();
    expect(await screen.findByText('2 人代問中')).toBeInTheDocument(); expect(screen.getByText('3 人喜歡')).toBeInTheDocument();
    expect(asked).toEqual([{ path: read, signedIn: true }, { path: read, signedIn: false }]);
  });
});

describe('the number of people asking', () => {
  const answer = (over: object) => { counts.items = [{ ...counts.items[0], ...over }]; };
  const original = counts.items;
  afterEach(() => { counts.items = original; });

  it('is left out when nobody is asking', async () => {
    accepted = true; answer({ inquiringCount: 0 }); show();
    expect(await screen.findByText('3 人喜歡')).toBeInTheDocument();
    expect(screen.queryByText(/人代問中/)).not.toBeInTheDocument();
  });

  it('stays, as —, when it is not known: that is not the same as nobody', async () => {
    accepted = true; answer({ inquiringCount: null }); show();
    expect(await screen.findByText('3 人喜歡')).toBeInTheDocument();
    expect(screen.getByText('— 人代問中')).toBeInTheDocument();
  });
});

describe('a like that could not be read or confirmed', () => {
  const operation = { pending: null, ready: true, busy: false, issue: '', unanswered: false, toggle: vi.fn(), recover: vi.fn(), reload: vi.fn() };
  const at = (path: string, over: object) => { vi.mocked(useInterestOperation).mockReturnValue({ ...operation, ...over });
    render(<MemoryRouter initialEntries={[path]}><AuthContext.Provider value={member}><ProductInterestProvider><p>page</p></ProductInterestProvider></AuthContext.Provider></MemoryRouter>); };
  it.each([['/explore', { issue: 'restore' }], ['/explore', { pending: 'x', issue: 'unknown' }], ['/chat', { pending: 'x', issue: 'unknown', unanswered: true }]])('covers nothing on %s with %j', (path, over) => {
    at(path, over); expect(screen.getByText('page')).toBeVisible(); expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
  });
  it('asks elsewhere once several tries have gone unanswered', () => {
    at('/explore', { pending: 'x', issue: 'unknown', unanswered: true }); expect(screen.getByRole('complementary', { name: '喜歡操作待核對' })).toHaveTextContent('剛才按的「喜歡」還不知道有沒有成功。');
  });
});
