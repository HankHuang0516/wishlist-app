import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PartnerPage from './PartnerPage';

beforeEach(() => { localStorage.setItem('user-locale', 'zh-TW'); });
afterEach(() => { localStorage.removeItem('user-locale'); vi.restoreAllMocks(); });

// Until 2026-12-25 this page said that nothing is copied in bulk and that permission comes first, while the home page says that the site
// has tens of thousands of items gathered from public websites. It says what is done, and how to have an item taken down.
describe('page for shops and sellers', () => {
  it('says where the items come from, that each links to its original, and how to have one taken down', () => {
    render(<MemoryRouter><PartnerPage /></MemoryRouter>);
    expect(document.title).toBe('供給合作｜Wishlist.ai');
    expect(screen.getByRole('heading', { name: '讓好物，遇見正在尋找它的人。' })).toBeInTheDocument();
    for (const title of ['整理公開的商品資訊', '每件都附原文連結', '您要求撤下，我們就撤下', '想撤下商品', '想自己提供商品']) expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    expect(screen.getByText(/我們不是這些商品的賣家，也不收款/)).toBeInTheDocument();
    expect(screen.getByText(/不需要提供賣場密碼/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '到支援頁' })).toHaveAttribute('href', '/support');
    // Every way to reach us that was here before is still here.
    expect(screen.getByRole('link', { name: '查看合作方式' })).toHaveAttribute('href', '#cooperation');
    expect(screen.getByRole('link', { name: '聯絡 Wishlist.ai' })).toHaveAttribute('href', '/partners/inquiry');
    expect(screen.getByRole('link', { name: '提出合作意向' })).toHaveAttribute('href', '/partners/inquiry');
    expect(screen.getByText('Wishlist.AI 的 Hank')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'EClaw 合作名片' })).toHaveAttribute('href', 'https://eclawbot.com/c/pe3vqm');
    expect(screen.getByRole('link', { name: 'hankhuang0516@gmail.com' })).toHaveAttribute('href', 'mailto:hankhuang0516@gmail.com');
  });

  it.each([['zh-TW', /複製整站|先確認|試點|雙北|授權|私人預檢|小量/], ['en-US', /entire site|pilot|permission|private check|Taipei/i]])('promises nothing that is not done (%s)', (locale, gone) => {
    localStorage.setItem('user-locale', locale);
    render(<MemoryRouter><PartnerPage /></MemoryRouter>);
    expect(document.body.textContent).not.toMatch(gone);
  });

  it('says the same in English', () => {
    localStorage.setItem('user-locale', 'en-US');
    render(<MemoryRouter><PartnerPage /></MemoryRouter>);
    expect(document.title).toBe('Supply partnerships | Wishlist.ai');
    for (const title of ['Help good things find the people looking for them.', 'We gather public item information', 'Every item links to its original', 'Ask us, and we take it down', 'Have an item taken down', 'Supply items yourself']) expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to the support page' })).toHaveAttribute('href', '/support');
    expect(screen.getByRole('link', { name: 'Explore the process' })).toHaveAttribute('href', '#cooperation');
    expect(screen.getByRole('link', { name: 'Submit a partnership inquiry' })).toHaveAttribute('href', '/partners/inquiry');
    expect(document.body.textContent!.replace('Wishlist.AI 的 Hank', '')).not.toMatch(/[\u4e00-\u9fff]/);
  });

  it('keeps the inquiry route usable when locale storage is unavailable and restores the previous document title on departure', () => {
    vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => { throw Error('unavailable'); });
    document.title = 'Previous title';
    render(<MemoryRouter initialEntries={['/partners']}><Routes>
      <Route path="/partners" element={<PartnerPage />} />
      <Route path="/partners/inquiry" element={<h1>Inquiry route fixture</h1>} />
    </Routes></MemoryRouter>);
    expect(document.title).toBe('Supply partnerships | Wishlist.ai');
    fireEvent.click(screen.getByRole('link', { name: 'Contact Wishlist.ai' }));
    expect(screen.getByRole('heading', { name: 'Inquiry route fixture' })).toBeInTheDocument();
    expect(document.title).toBe('Previous title');
  });
});
