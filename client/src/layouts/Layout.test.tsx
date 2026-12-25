import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Layout from './Layout';

const auth = vi.hoisted(() => ({ isAuthenticated: true, logout: vi.fn(), user: { isPremium: true } }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../components/FeedbackModal', () => ({ default: ({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) => isOpen ? <div role="dialog" aria-label="Fixture feedback"><button onClick={onClose}>Close fixture</button></div> : null }));
beforeEach(() => { localStorage.setItem('user-locale', 'en-US'); auth.isAuthenticated = true; auth.logout.mockClear(); });
afterEach(() => { localStorage.removeItem('user-locale'); vi.restoreAllMocks(); });

it('keeps one English settings entry, all footer destinations, and functional help and logout actions', () => {
  render(<MemoryRouter initialEntries={['/settings']}><Layout /></MemoryRouter>);
  expect(screen.getAllByRole('link', { name: 'Settings' })).toHaveLength(1);
  expect(screen.getByText('Premium member')).toBeInTheDocument();
  const footer = screen.getByRole('contentinfo');
  for (const [name, path] of [['Terms of Use', '/terms'], ['Privacy Policy', '/privacy'], ['Support and contact', '/support'], ['Account deletion', '/account-deletion'], ['Supply partnerships', '/partners'], ['Changelog', '/changelog']]) {
    expect(within(footer).getByRole('link', { name })).toHaveAttribute('href', path);
  }
  fireEvent.click(screen.getByRole('button', { name: 'Feedback and help' }));
  expect(screen.getByRole('dialog', { name: 'Fixture feedback' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Close fixture' }));
  fireEvent.click(within(footer).getByRole('button', { name: 'Feedback' }));
  expect(screen.getByRole('dialog', { name: 'Fixture feedback' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  expect(auth.logout).toHaveBeenCalledOnce();
});

it('preserves the Chinese shell and single settings link', () => {
  localStorage.setItem('user-locale', 'zh-TW');
  render(<MemoryRouter initialEntries={['/settings']}><Layout /></MemoryRouter>);
  expect(screen.getAllByRole('link', { name: '設定' })).toHaveLength(1);
  expect(screen.getByRole('button', { name: '登出' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '支援與聯絡' })).toHaveAttribute('href', '/support');
});

it('keeps public login and policy links usable without locale storage', () => {
  auth.isAuthenticated = false;
  vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => { throw Error('storage unavailable'); });
  render(<MemoryRouter><Layout /></MemoryRouter>);
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
  expect(screen.getByRole('link', { name: 'Account deletion' })).toHaveAttribute('href', '/account-deletion');
  const mobile=screen.getByRole('navigation');expect(within(mobile).getAllByRole('link')).toHaveLength(4);for(const path of ['/explore','/wishes','/chat','/settings'])expect(within(mobile).getAllByRole('link').some(link=>link.getAttribute('href')===path)).toBe(true);
});

// Without signing in, the wide header had only Sign in and help: the way to the items was one small green line on the home page.
it.each([['zh-TW', '探索', '登入', '意見回饋與協助'], ['en-US', 'Explore', 'Sign in', 'Feedback and help']])('offers a visitor Explore in the wide header, before the buttons that were there (%s)', (locale, explore, signIn, help) => {
  localStorage.setItem('user-locale', locale); auth.isAuthenticated = false;
  const view = render(<MemoryRouter initialEntries={['/']}><Layout /></MemoryRouter>);
  const header = within(screen.getByRole('banner')), link = header.getByRole('link', { name: explore });
  expect(link).toHaveAttribute('href', '/explore'); expect(link).not.toHaveAttribute('aria-current');
  // On a phone the bar at the bottom has it; the header there stays as it was.
  expect(link).toHaveClass('hidden', 'sm:inline-flex', 'min-h-11');
  expect([link.nextElementSibling, link.nextElementSibling?.nextElementSibling]).toEqual([header.getByRole('link', { name: signIn }), header.getByRole('button', { name: help })]);
  view.unmount();
  const there = render(<MemoryRouter initialEntries={['/explore']}><Layout /></MemoryRouter>);
  expect(within(screen.getByRole('banner')).getByRole('link', { name: explore })).toHaveAttribute('aria-current', 'page');
  there.unmount();
  auth.isAuthenticated = true;
  render(<MemoryRouter initialEntries={['/']}><Layout /></MemoryRouter>);
  expect(within(screen.getByRole('banner')).getAllByRole('link').filter(entry => entry.getAttribute('href') === '/explore')).toHaveLength(1);
});

it('does not point the sign-in page at itself from the header, and keeps the link everywhere else', () => {
  auth.isAuthenticated = false;
  const view = render(<MemoryRouter initialEntries={['/login']}><Layout /></MemoryRouter>);
  expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Wishlist.ai' })).toHaveAttribute('href', '/');
  expect(screen.getByRole('button', { name: 'Feedback and help' })).toBeInTheDocument();
  view.unmount();
  for (const route of ['/register', '/forgot-password', '/explore']) {
    const other = render(<MemoryRouter initialEntries={[route]}><Layout /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
    other.unmount();
  }
});
