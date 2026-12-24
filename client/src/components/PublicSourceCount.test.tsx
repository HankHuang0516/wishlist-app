import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import PublicSourceCount from './PublicSourceCount';
const reads = vi.hoisted(() => ({ publicApi: vi.fn() }));
vi.mock('../lib/marketplaceApi', () => reads);
beforeEach(() => { localStorage.setItem('user-locale', 'zh-TW'); reads.publicApi.mockReset(); });
afterEach(() => { localStorage.clear(); });
const mount = () => render(<MemoryRouter><PublicSourceCount /></MemoryRouter>);
it('says in plain words how many second-hand items there are and links to them', async () => {
 reads.publicApi.mockResolvedValue({ count: 79140, enabled: true }); const view=mount();
 expect(await screen.findByRole('link', { name: '站上有 79,140 件二手商品可以逛' })).toHaveAttribute('href', '/explore');
 expect(view.container).not.toHaveTextContent('庫存待確認');
 expect(reads.publicApi).toHaveBeenCalledWith('/source-leads/summary', { signal: expect.any(AbortSignal) });
});
it.each(['en-US','en-GB','ja-JP'])('says it in English for a visitor who does not read Chinese (%s)', async locale => {
 localStorage.setItem('user-locale', locale); reads.publicApi.mockResolvedValue({ count: 1234, enabled: true }); const view=mount();
 expect(await screen.findByRole('link', { name: 'Browse 1,234 second-hand items' })).toBeInTheDocument();expect(view.container).not.toHaveTextContent(/[\u4e00-\u9fff]/);
});
it.each([{count:0,enabled:true},{count:475,enabled:false}])('says nothing when nothing is public: %j', async value => {
 reads.publicApi.mockResolvedValue(value); const view=mount();
 await waitFor(() => expect(view.container).toBeEmptyDOMElement());
});
it.each([{count:-1,enabled:true},{count:1.5,enabled:true},{count:'475',enabled:true},null])('shows no number for an answer that cannot be read: %j', async value => {
 reads.publicApi.mockResolvedValue(value); mount(); await waitFor(() => expect(reads.publicApi).toHaveBeenCalled());
 expect(await screen.findByRole('link', { name: '站上有二手商品可以逛' })).toHaveAttribute('href', '/explore');
});
it('shows no number while reading or after a failed read', async () => {
 let reject!: (reason: Error) => void;
 reads.publicApi.mockReturnValue(new Promise((_resolve,no)=>{reject=no;})); const view=mount();
 expect(view.container).not.toHaveTextContent(/\d/); reject(Error('synthetic offline'));
 await Promise.resolve(); await Promise.resolve(); expect(view.container).not.toHaveTextContent(/\d/);expect(screen.getByRole('link', { name: '站上有二手商品可以逛' })).toBeInTheDocument();
});
it('aborts a departed page so a late count cannot update it', () => {
 reads.publicApi.mockReturnValue(new Promise(()=>{})); const view=mount(); const signal=reads.publicApi.mock.calls[0][1].signal;
 view.unmount(); expect(signal.aborted).toBe(true);
});
