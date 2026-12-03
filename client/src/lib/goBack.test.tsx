import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BrowserRouter, Link, MemoryRouter, Route, Routes, useLocation, useNavigationType } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { hasInAppPrevious, useGoBack } from './goBack';

// Owner rule (Hank, 2026-12-03): Back returns to the previous step; only with no earlier page of the app does it go
// to the page's parent, and then without adding a history entry.
function Where() { const location = useLocation(), type = useNavigationType(); return <output aria-label="where">{location.pathname + location.search + ' ' + type}</output>; }
function BackButton() { const goBack = useGoBack('/parent'); return <button type="button" onClick={goBack}>Back</button>; }
const app = <><Where /><Routes>
  <Route path="/a" element={<><Link to="/b">to b</Link><Link to="/b" replace>replace with b</Link></>} />
  <Route path="/b" element={<BackButton />} />
  <Route path="/parent" element={<p>parent</p>} />
</Routes></>;
const where = () => screen.getByLabelText('where');
const back = () => fireEvent.click(screen.getByRole('button', { name: 'Back' }));

describe('useGoBack in a MemoryRouter', () => {
  it('returns to the previous entry, with its own address', () => {
    render(<MemoryRouter initialEntries={['/a?q=1', '/b']}>{app}</MemoryRouter>);
    back();
    expect(where()).toHaveTextContent('/a?q=1 POP');
  });
  it('returns to the page that opened it', () => {
    render(<MemoryRouter initialEntries={['/a']}>{app}</MemoryRouter>);
    fireEvent.click(screen.getByRole('link', { name: 'to b' }));
    back();
    expect(where()).toHaveTextContent('/a POP');
  });
  it('opened directly, replaces itself with the parent', () => {
    render(<MemoryRouter initialEntries={['/b']}>{app}</MemoryRouter>);
    back();
    expect(where()).toHaveTextContent('/parent REPLACE');
  });
  it('a first entry that was replaced still has nothing before it', () => {
    render(<MemoryRouter initialEntries={['/a']}>{app}</MemoryRouter>);
    fireEvent.click(screen.getByRole('link', { name: 'replace with b' }));
    back();
    expect(where()).toHaveTextContent('/parent REPLACE');
  });
});

describe('useGoBack in a BrowserRouter', () => {
  afterEach(() => window.history.replaceState(null, '', '/'));
  it('opened directly, goes to the parent without adding a history entry', () => {
    window.history.replaceState(null, '', '/b');
    const length = window.history.length;
    render(<BrowserRouter>{app}</BrowserRouter>);
    back();
    expect(where()).toHaveTextContent('/parent REPLACE');
    expect(window.location.pathname).toBe('/parent');
    expect(window.history.length).toBe(length);
  });
  it('returns to the previous page of the app', async () => {
    window.history.replaceState(null, '', '/a?q=1');
    render(<BrowserRouter>{app}</BrowserRouter>);
    fireEvent.click(screen.getByRole('link', { name: 'to b' }));
    expect(where()).toHaveTextContent('/b PUSH');
    back();
    await waitFor(() => expect(where()).toHaveTextContent('/a?q=1 POP'));
    expect(window.location.pathname + window.location.search).toBe('/a?q=1');
  });
});

describe('hasInAppPrevious', () => {
  afterEach(() => window.history.replaceState(null, ''));
  it('reads the memory history index, otherwise the browser entry position', () => {
    expect(hasInAppPrevious({ index: 1 })).toBe(true);
    expect(hasInAppPrevious({ index: 0 })).toBe(false);
    window.history.replaceState({ idx: 2 }, '');
    expect(hasInAppPrevious({})).toBe(true);
    window.history.replaceState({ idx: 0 }, '');
    expect(hasInAppPrevious({})).toBe(false);
    window.history.replaceState(null, '');
    expect(hasInAppPrevious({})).toBe(false);
  });
});
