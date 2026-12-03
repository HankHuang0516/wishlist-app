import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigationType } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import ChangelogPage from './ChangelogPage';
import NotFound from './NotFound';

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
