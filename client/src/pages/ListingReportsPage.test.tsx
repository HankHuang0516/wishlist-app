import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigationType } from 'react-router-dom';
import { webcrypto } from 'node:crypto';
import { AuthContext } from '../context/AuthContext';
import { privatePendingStore } from '../lib/webPendingStore';
import ListingReportsPage from './ListingReportsPage';
let original: string | null;
beforeEach(() => { original = localStorage.getItem('user-locale'); });
afterEach(() => { if (original === null) localStorage.removeItem('user-locale'); else localStorage.setItem('user-locale', original); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
it.each(['en-US', 'zh-TW'])('provides the original guest report return path in %s without private reads', async locale => {
  localStorage.setItem('user-locale', locale); const fetch = vi.spyOn(window, 'fetch');
  render(<MemoryRouter><AuthContext.Provider value={{ user: null, token: null, login: vi.fn(), logout: vi.fn(), refreshUser: vi.fn(), isAuthenticated: false }}><ListingReportsPage /></AuthContext.Provider></MemoryRouter>);
  expect(screen.getByRole('heading', { name: locale === 'en-US' ? 'My item reports' : '我的商品檢舉' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: locale === 'en-US' ? 'Sign in' : '登入' })).toHaveAttribute('href', '/login?next=%2Freports'); expect(fetch).not.toHaveBeenCalled();
});

// Owner rule (Hank, 2026-12-03): closing the reports goes back to the page that opened them (settings) rather than
// adding another settings entry; opened directly, it replaces itself with settings.
function Where() { const location = useLocation(), type = useNavigationType(); return <output aria-label="where">{location.pathname + location.search + ' ' + type}</output>; }
const signedIn = { user: { id: 19, phoneNumber: 'synthetic' }, token: 'synthetic', login: vi.fn(), logout: vi.fn(), refreshUser: vi.fn(), isAuthenticated: true };
const routed = (entries: string[]) => <MemoryRouter initialEntries={entries}><AuthContext.Provider value={signedIn}><Where /><Routes><Route path="/reports" element={<ListingReportsPage />} /><Route path="/settings" element={<p>設定頁</p>} /></Routes></AuthContext.Provider></MemoryRouter>;
it('closing goes back to the settings entry that opened the reports', () => {
  localStorage.setItem('user-locale', 'zh-TW'); vi.spyOn(privatePendingStore, 'get').mockImplementation(() => new Promise(() => {})); vi.stubGlobal('crypto', webcrypto);
  render(routed(['/settings?section=services', '/reports'])); fireEvent.click(screen.getByRole('button', { name: '關閉' }));
  expect(screen.getByLabelText('where')).toHaveTextContent('/settings?section=services POP');
});
it('closing reports opened directly replaces them with settings', () => {
  localStorage.setItem('user-locale', 'zh-TW'); vi.spyOn(privatePendingStore, 'get').mockImplementation(() => new Promise(() => {})); vi.stubGlobal('crypto', webcrypto);
  render(routed(['/reports'])); fireEvent.click(screen.getByRole('button', { name: '關閉' }));
  expect(screen.getByLabelText('where')).toHaveTextContent('/settings REPLACE');
});
