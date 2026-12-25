import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigationType } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import ChangelogPage from './ChangelogPage';
import NotFound from './NotFound';
import { changelogData } from '../data/changelog';

// Owner rule (Hank, 2026-12-03): 「返回是回到上一動 不是跳轉到其他地方」. The changelog is linked from the footer of every
// page and a missing page is reached from any link, so Back returns to that page; opened directly, to the home page.
function Where() { const location = useLocation(), type = useNavigationType(); return <output aria-label="where">{location.pathname + location.search + ' ' + type}</output>; }
const routed = (entries: string[]) => <MemoryRouter initialEntries={entries}><Where /><Routes>
  <Route path="/" element={<p>首頁</p>} />
  <Route path="/explore" element={<p>探索頁</p>} />
  <Route path="/changelog" element={<ChangelogPage />} />
  <Route path="*" element={<NotFound />} />
</Routes></MemoryRouter>;
afterEach(() => localStorage.clear());

describe.each([['/changelog'], ['/no-such-page']])('%s Back', path => {
  it.each(['zh-TW', 'en-US'])('returns to the page it was opened from (%s)', locale => {
    localStorage.setItem('user-locale', locale);
    render(routed(['/explore?view=list', path]));
    fireEvent.click(screen.getByRole('button', { name: locale === 'zh-TW' ? '返回' : 'Back' }));
    expect(screen.getByLabelText('where')).toHaveTextContent('/explore?view=list POP');
  });
  it('opened directly, goes to the home page without adding an entry', () => {
    localStorage.setItem('user-locale', 'zh-TW');
    render(routed([path]));
    fireEvent.click(screen.getByRole('button', { name: '返回' }));
    expect(screen.getByLabelText('where')).toHaveTextContent('/ REPLACE');
    expect(screen.getByText('首頁')).toBeInTheDocument();
  });
});

it('the missing page offers one Back button, not a button inside a link', () => {
  localStorage.setItem('user-locale', 'zh-TW');
  render(routed(['/no-such-page']));
  expect(screen.getByRole('button', { name: '返回' }).closest('a')).toBeNull();
});

it.each([['zh-TW', '找不到這一頁', '可能已經移走，或是網址打錯了。', '去逛二手商品'], ['en-US', 'Page not found', 'It may have moved, or the address may be mistyped.', 'Browse second-hand items']])('says in %s that the page is missing and offers somewhere to go', (locale, title, body, browse) => {
  localStorage.setItem('user-locale', locale);
  render(routed(['/no-such-page']));
  expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
  expect(screen.getByText(body)).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: title }).parentElement).not.toHaveTextContent(locale === 'zh-TW' ? /[a-z]{3}/i : /[\u4e00-\u9fff]/);
  fireEvent.click(screen.getByRole('link', { name: browse }));
  expect(screen.getByLabelText('where')).toHaveTextContent('/explore PUSH');
});

// All versions at once made a phone page of 32,140px, each marked Fullstack, Frontend or Backend.
it.each([['zh-TW', '看更早的'], ['en-US', 'Show earlier versions']])('lists the latest ten versions and the earlier ones on request, without engineering labels (%s)', (locale, more) => {
  localStorage.setItem('user-locale', locale);
  render(routed(['/changelog']));
  const shown = () => screen.getAllByText(/^v\d+\.\d+\.\d+$/).map(entry => entry.textContent!.slice(1));
  expect(shown()).toEqual(changelogData.slice(0, 10).map(entry => entry.version));
  for (let clicks = 0; screen.queryByRole('button', { name: more }); clicks++) { expect(clicks).toBeLessThan(10); fireEvent.click(screen.getByRole('button', { name: more })); }
  expect(shown()).toEqual(changelogData.map(entry => entry.version));
  expect(screen.queryByText(/^(Frontend|Backend|Fullstack)$/)).not.toBeInTheDocument();
  expect(screen.queryByText(/驗證案例|__tests__|\.tsx?\b/)).not.toBeInTheDocument();
});
