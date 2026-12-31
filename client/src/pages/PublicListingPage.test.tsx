import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { ContextType } from 'react';
import PublicListingPage from './PublicListingPage';
import { API_URL } from '../config';
import { AuthContext } from '../context/AuthContext';
import { makeListing, responseOk } from '../__tests__/fixtures/marketplace';
// These cases isolate public-product/share requests; price evidence has its own
// stale-response, current-price and public-API tests in ProductRetailPriceNote.
vi.mock('../components/ProductRetailPriceNote',()=>({default:()=>null}));
// The view-count report (board 1447) has its own tests in lib/productView.test.ts; here it would
// only add a fetch these request-count cases are not about.
vi.mock('../lib/productView',()=>({useReportProductView:()=>{}}));

const id = 'b5abf861-a66d-4072-876b-4f0ab3172dac';
const anonymous = { token: null, user: null, login: vi.fn(), logout: vi.fn(), refreshUser: vi.fn(), isAuthenticated: false };
const listing = () => ({ ...makeListing('二手檯燈'), id, version: 3, description: '九成新', price: '590', owner: { id: 3, name: '賣家' }, location: { ...makeListing().location, district: '中山區' } });
const view = (path: string, auth: NonNullable<ContextType<typeof AuthContext>> = anonymous) => <MemoryRouter initialEntries={[path]}><AuthContext.Provider value={auth}><Routes>
  <Route path="/listings/:id" element={<PublicListingPage />} />
</Routes></AuthContext.Provider></MemoryRouter>;
const mount = (path: string) => render(view(path));
let originalLocale: string | null;
beforeEach(() => { originalLocale = localStorage.getItem('user-locale'); localStorage.setItem('user-locale', 'zh-TW'); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers();
  if (originalLocale === null) localStorage.removeItem('user-locale'); else localStorage.setItem('user-locale', originalLocale);
});

describe('public listing share destination', () => {
  it('provides bounded keyboard-accessible photo navigation and labels only the selected marketing illustration', async () => {
    const first=listing().media[0], secondId='19c8cf1b-9911-4e82-b54d-684f5ed95326';
    const second={...first,id:secondId,imageUrl:first.imageUrl.replace(first.id,secondId),thumbnailUrl:first.thumbnailUrl.replace(first.id,secondId),capturePurpose:'AI_MARKETING'};
    vi.stubGlobal('fetch',vi.fn(async()=>responseOk({...listing(),media:[first,second]})));
    mount('/listings/'+id);await screen.findByRole('heading',{name:'二手檯燈'});
    expect(screen.getByRole('button',{name:'上一張商品照片'})).toBeDisabled();
    expect(screen.getByRole('img',{name:'二手檯燈商品照片1'})).toBeVisible();
    expect(screen.queryByText('AI 行銷示意圖')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'下一張商品照片'}));
    expect(screen.getByRole('img',{name:'二手檯燈商品行銷示意圖2'})).toBeVisible();
    expect(screen.getByText('AI 行銷示意圖')).toBeVisible();
    expect(screen.getByRole('button',{name:'下一張商品照片'})).toBeDisabled();
    fireEvent.click(screen.getByRole('button',{name:'上一張商品照片'}));
    expect(screen.getByRole('img',{name:'二手檯燈商品照片1'})).toBeVisible();
    expect(screen.queryByText('AI 行銷示意圖')).not.toBeInTheDocument();
  });
  it('keeps incomplete map/public listing projections rejected even when metadata can describe absent photos', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => responseOk({ ...listing(), media: [], location: null, deliveryMethods: [] })));
    mount('/listings/' + id);
    await screen.findByRole('heading', { name: '這件商品現在讀不到' });
    expect(screen.queryByRole('button', { name: '分享商品' })).not.toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });
  it('labels selected AI imagery as an illustration rather than an item photograph', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => responseOk({ ...listing(), media: listing().media.map(photo => ({ ...photo, capturePurpose: 'AI_MARKETING' })) })));
    mount('/listings/' + id);
    await screen.findByRole('heading', { name: '二手檯燈' });
    expect(screen.getByRole('img', { name: '二手檯燈商品行銷示意圖1' })).toBeInTheDocument();
    expect(screen.getByText('AI 行銷示意圖')).toBeVisible();
    expect(screen.queryByRole('img', { name: '二手檯燈商品照片1' })).not.toBeInTheDocument();
  });
  it('keeps the same honest AI image description in English', async () => {
    localStorage.setItem('user-locale', 'en-US');
    vi.stubGlobal('fetch', vi.fn(async () => responseOk({ ...listing(), media: listing().media.map(photo => ({ ...photo, capturePurpose: 'AI_MARKETING' })) })));
    mount('/listings/' + id);
    await screen.findByRole('heading', { name: '二手檯燈' });
    expect(screen.getByRole('img', { name: '二手檯燈 item marketing illustration 1' })).toBeInTheDocument();
    expect(screen.getByText('AI marketing illustration')).toBeVisible();
    expect(screen.queryByRole('img', { name: '二手檯燈 item photo 1' })).not.toBeInTheDocument();
  });
  it('shows an area typed in the wrong boxes as 縣市, 區, 里', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => responseOk({ ...listing(), location: { ...listing().location, county: '成功里', district: '板橋區' } })));
    mount('/listings/' + id);
    expect(await screen.findByText(/新北市板橋區成功里/)).toBeInTheDocument();
  });
  it.each([false, true])('shows the public listing without login or private fields (older browser: %s)', async olderBrowser => {
    if (olderBrowser) vi.stubGlobal('AbortSignal', class {});
    const fetch = vi.fn(async () => responseOk({ ...listing(), privatePhone: 'DO_NOT_SHOW' }));
    vi.stubGlobal('fetch', fetch);
    mount(`/listings/${id}`);
    expect(await screen.findByRole('heading', { name: '二手檯燈' })).toBeInTheDocument();
    expect(screen.getByText('NT$ 590')).toBeInTheDocument();
    expect(screen.getByText(/臺北市中山區/)).toBeInTheDocument();
    expect(screen.queryByText('DO_NOT_SHOW')).not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith(`${API_URL}/listings/${id}`, expect.objectContaining({ cache: 'no-store', redirect: 'error' }));
    expect(fetch.mock.calls[0]).toHaveLength(2);
    expect(screen.getByRole('link', { name: '登入以聯絡賣家或檢舉商品' })).toHaveAttribute('href', '/login?next=' + encodeURIComponent('/listings/' + id));
    expect(screen.getByRole('link', { name: '在探索地圖定位此商品' })).toHaveAttribute('href', '/explore?listing=' + id);
    expect(screen.getByRole('img', { name: '二手檯燈商品照片1' })).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(screen.queryByText('AI 行銷示意圖')).not.toBeInTheDocument();
  });
  it('hides removed goods from visitors and does not fetch invalid IDs', async () => {
    const fetch = vi.fn(async () => new Response('{"errorCode":"NOT_FOUND"}', { status: 404 }));
    vi.stubGlobal('fetch', fetch);
    mount(`/listings/${id}`);
    expect(await screen.findByRole('heading', { name: '這件商品已下架或不再公開' })).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    mount('/listings/invalid');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it.each([
    { price: 'not-a-price' }, { currency: 'USD' }, { version: 0 }, { version: 2147483648 },
    { id: 'a2377304-60af-40c4-b568-37170d93e605' },
    { media: [{ id, imageUrl: 'https://untrusted.example/image.jpg', thumbnailUrl: 'https://untrusted.example/thumb.jpg' }] },
  ])('rejects malformed or untrusted public projections without displaying wrong information: %j', async change => {
    vi.stubGlobal('fetch', vi.fn(async () => responseOk({ ...listing(), ...change })));
    mount('/listings/' + id);
    await screen.findByRole('heading', { name: '這件商品現在讀不到' });
    expect(screen.queryByRole('button', { name: '分享商品' })).not.toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '這件商品已下架或不再公開' })).not.toBeInTheDocument();
  });
  it('allows retry after a read failure, without reporting unavailable or making a private request', async () => {
    const fetch = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(responseOk(listing()));
    vi.stubGlobal('fetch', fetch); mount('/listings/' + id);
    await screen.findByRole('heading', { name: '這件商品現在讀不到' });
    fireEvent.click(screen.getByRole('button', { name: '重新載入商品' }));
    await screen.findByRole('heading', { name: '二手檯燈' }); expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('copies real product title, price and a versioned link, not website-only information', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } }); vi.stubGlobal('fetch', vi.fn(async () => responseOk(listing())));
    mount('/listings/' + id); await screen.findByRole('heading', { name: '二手檯燈' });
    fireEvent.click(screen.getByRole('button', { name: '分享商品' }));
    await screen.findByText('商品資訊與連結已複製');
    expect(writeText).toHaveBeenCalledWith(`看看「二手檯燈」｜NT$ 590\n${window.location.origin}/listings/${id}?v=3`);
  });
  it('provides selectable read-only product text when clipboard access fails without claiming it was copied', async () => {
    const writeText = vi.fn().mockRejectedValue(new DOMException('PRIVATE_PERMISSION_DETAIL', 'NotAllowedError'));
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    vi.stubGlobal('fetch', vi.fn(async () => responseOk(listing())));
    mount('/listings/' + id); await screen.findByRole('heading', { name: '二手檯燈' });
    fireEvent.click(screen.getByRole('button', { name: '分享商品' }));
    const manual = await screen.findByRole('textbox', { name: '商品分享文字與連結' });
    expect(manual).toHaveAttribute('readonly');
    expect(manual).toHaveValue(`看看「二手檯燈」｜NT$ 590\n${window.location.origin}/listings/${id}?v=3`);
    expect(screen.getByText('無法自動分享，請手動複製下方商品資訊與連結。')).toBeInTheDocument();
    expect(screen.queryByText('商品資訊與連結已複製')).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain('PRIVATE_PERMISSION_DETAIL');
    expect(writeText).toHaveBeenCalledTimes(1);
  });
  it('keeps an explicit English manual alternative usable when both browser share APIs are absent', async () => {
    localStorage.setItem('user-locale', 'en-US');
    vi.stubGlobal('navigator', {});
    const fetch = vi.fn(async () => responseOk({ ...listing(), price: '0' }));
    vi.stubGlobal('fetch', fetch);
    mount('/listings/' + id); await screen.findByRole('heading', { name: '二手檯燈' });
    fireEvent.click(screen.getByRole('button', { name: 'Show sharing text and link' }));
    expect(screen.getByRole('textbox', { name: 'Item sharing text and link' })).toHaveValue(`Take a look: 二手檯燈 | Free\n${window.location.origin}/listings/${id}?v=3`);
    expect(fetch).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Hide sharing text' }));
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Share item' }));
    expect(await screen.findByRole('textbox', { name: 'Item sharing text and link' })).toHaveAttribute('readonly');
    expect(screen.getByText('Automatic sharing is unavailable. Copy the item details and link below manually.')).toBeInTheDocument();
    expect(screen.queryByText('Item details and link copied')).not.toBeInTheDocument();
  });
  it('falls back to manual text for rejected native sharing, while a cancelled share stays quiet', async () => {
    const share = vi.fn().mockRejectedValueOnce(new DOMException('cancelled', 'AbortError')).mockRejectedValueOnce(new DOMException('PRIVATE_NATIVE_DETAIL', 'NotAllowedError'));
    vi.stubGlobal('navigator', { share });
    vi.stubGlobal('fetch', vi.fn(async () => responseOk(listing())));
    mount('/listings/' + id); await screen.findByRole('heading', { name: '二手檯燈' });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '分享商品' })));
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '分享商品' })));
    expect(screen.getByRole('textbox', { name: '商品分享文字與連結' })).toHaveValue(`看看「二手檯燈」｜NT$ 590\n${window.location.origin}/listings/${id}?v=3`);
    expect(share).toHaveBeenCalledTimes(2);
    expect(document.body.textContent).not.toContain('PRIVATE_NATIVE_DETAIL');
  });
  it('rechecks the public item explicitly and replaces both old sharing text and status with the current version', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(responseOk(listing())).mockResolvedValueOnce(responseOk({ ...listing(), title: '更新後檯燈', price: '0', status: 'RESERVED', version: 4 }));
    vi.stubGlobal('fetch', fetch); vi.stubGlobal('navigator', {});
    mount('/listings/' + id); await screen.findByRole('heading', { name: '二手檯燈' });
    fireEvent.click(screen.getByRole('button', { name: '顯示分享文字與連結' }));
    expect(screen.getByRole('textbox')).toHaveValue(`看看「二手檯燈」｜NT$ 590\n${window.location.origin}/listings/${id}?v=3`);
    fireEvent.click(screen.getByRole('button', { name: '重新載入商品' }));
    await screen.findByRole('heading', { name: '更新後檯燈' });
    expect(screen.getByText('已保留')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '顯示分享文字與連結' }));
    expect(screen.getByRole('textbox')).toHaveValue(`看看「更新後檯燈」｜免費贈送\n${window.location.origin}/listings/${id}?v=4`);
    expect(fetch).toHaveBeenCalledTimes(2);
    for (const call of fetch.mock.calls) expect(call[1]).toMatchObject({ credentials:'omit', cache:'no-store', redirect:'error' });
  });
  it('keeps the item while a read cannot be answered, and removes it once the server says it is gone', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(responseOk(listing())).mockResolvedValueOnce(new Response('{}', { status: 500 })).mockResolvedValueOnce(new Response('{}', { status: 404 }));
    vi.stubGlobal('fetch', fetch);
    mount('/listings/' + id); await screen.findByRole('heading', { name: '二手檯燈' });
    fireEvent.click(screen.getByRole('button', { name: '顯示分享文字與連結' }));
    fireEvent.click(screen.getByRole('button', { name: '重新載入商品' }));
    await screen.findByText('這件商品現在讀不到');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '二手檯燈' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重新載入商品' }));
    await screen.findByRole('heading', { name: '這件商品已下架或不再公開' });
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '分享商品' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '登入以聯絡賣家或檢舉商品' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重新載入商品' }));
    expect(fetch).toHaveBeenCalledTimes(4);
  });
  it('uses native browser share when supported, without claiming cancellation as failure', async () => {
    const share = vi.fn().mockRejectedValue(new DOMException('cancelled', 'AbortError'));
    vi.stubGlobal('navigator', { share }); vi.stubGlobal('fetch', vi.fn(async () => responseOk(listing())));
    mount('/listings/' + id); await screen.findByRole('heading', { name: '二手檯燈' });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '分享商品' })));
    expect(share).toHaveBeenCalledWith({ title: '二手檯燈｜NT$ 590', text: '看看「二手檯燈」｜NT$ 590', url: `${window.location.origin}/listings/${id}?v=3` });
    expect(screen.queryByText('無法分享，請稍後重試。')).not.toBeInTheDocument();
  });
  it('keeps the current public read and original share payload while native sharing is pending', async () => {
    let finish!: () => void;
    const share = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    const fetch = vi.fn(async () => responseOk(listing()));
    vi.stubGlobal('navigator', { share }); vi.stubGlobal('fetch', fetch);
    mount('/listings/' + id); await screen.findByRole('heading', { name:'二手檯燈' });
    fireEvent.click(screen.getByRole('button', { name:'分享商品' }));
    expect(screen.getByRole('button', { name:'重新載入商品' })).toBeDisabled();
    expect(screen.getByRole('button', { name:'顯示分享文字與連結' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name:'重新載入商品' }));
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    expect(screen.getByRole('button', { name:'重新載入商品' })).toBeEnabled();
    expect(share).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledWith({ title:'二手檯燈｜NT$ 590',text:'看看「二手檯燈」｜NT$ 590',url:`${window.location.origin}/listings/${id}?v=3` });
  });
  it('rejects a just-expired manual share and removes sharing controls on foreground expiry', async () => {
    const row = { ...listing(), expiresAt:new Date(Date.now()+60_000).toISOString() };
    vi.stubGlobal('fetch',vi.fn(async()=>responseOk(row)));
    mount('/listings/'+id);await screen.findByRole('heading',{name:'二手檯燈'});
    fireEvent.click(screen.getByRole('button',{name:'顯示分享文字與連結'}));
    expect(screen.getByRole('textbox')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'收合分享文字'}));
    vi.spyOn(Date,'now').mockReturnValue(Date.parse(row.expiresAt));
    fireEvent.click(screen.getByRole('button',{name:'顯示分享文字與連結'}));
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByText('商品已失效，請重新載入核對。')).toBeInTheDocument();
    fireEvent(document,new Event('visibilitychange'));
    await screen.findByRole('heading',{name:'這件商品已下架或不再公開'});
    expect(screen.queryByRole('button',{name:'顯示分享文字與連結'})).not.toBeInTheDocument();
  });
  it('removes an already visible sharing textarea when the public item expires in the background', async () => {
    const row={...listing(),expiresAt:new Date(Date.now()+60_000).toISOString()};
    vi.stubGlobal('fetch',vi.fn(async()=>responseOk(row)));
    mount('/listings/'+id);await screen.findByRole('heading',{name:'二手檯燈'});
    fireEvent.click(screen.getByRole('button',{name:'顯示分享文字與連結'}));
    expect(screen.getByRole('textbox')).toBeInTheDocument();
    vi.spyOn(Date,'now').mockReturnValue(Date.parse(row.expiresAt));
    fireEvent(document,new Event('visibilitychange'));
    await screen.findByRole('heading',{name:'這件商品已下架或不再公開'});
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });
  it('does not expose a late old-session sharing failure or manual text in the new session', async () => {
    let reject!: (error: Error) => void;
    const share=vi.fn(()=>new Promise<void>((_resolve,no)=>{reject=no;}));
    // A signed-in page also reads the visitor's wishlists for its 加入願望清單 button; that read is not one of the two item reads.
    const items=[listing(),{...listing(),title:'新帳號的當前商品',version:4}];
    const fetch=vi.fn(async(url:unknown)=>String(url).includes('/product-wishes')?responseOk({lists:[],saved:[]}):responseOk(items.shift()));
    const auth={...anonymous,token:'synthetic-old',isAuthenticated:true,user:{id:4,phoneNumber:'synthetic-old'}};
    vi.stubGlobal('navigator',{share});vi.stubGlobal('fetch',fetch);
    const rendered=render(view('/listings/'+id,auth));await screen.findByRole('heading',{name:'二手檯燈'});
    fireEvent.click(screen.getByRole('button',{name:'分享商品'}));
    rendered.rerender(view('/listings/'+id,{...auth,token:'synthetic-new',user:{id:5,phoneNumber:'synthetic-new'}}));
    await screen.findByRole('heading',{name:'新帳號的當前商品'});
    await act(async()=>reject(new DOMException('PRIVATE_OLD_FAILURE','NotAllowedError')));
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByText('無法自動分享，請手動複製下方商品資訊與連結。')).not.toBeInTheDocument();
    expect(screen.getByRole('button',{name:'分享商品'})).toBeEnabled();
    expect(document.body.textContent).not.toContain('PRIVATE_OLD_FAILURE');
  });
  it('removes expired goods on foreground checks and no longer exposes contact or share', async () => {
    const listeners = vi.spyOn(document, 'addEventListener');
    const item = { ...listing(), expiresAt: new Date(Date.now() + 60_000).toISOString() };
    vi.stubGlobal('fetch', vi.fn(async () => responseOk(item))); mount('/listings/' + id);
    await screen.findByRole('heading', { name: '二手檯燈' }); vi.spyOn(Date, 'now').mockReturnValue(Date.parse(item.expiresAt));
    fireEvent(document, new Event('visibilitychange'));
    await screen.findByRole('heading', { name: '這件商品已下架或不再公開' });
    expect(screen.queryByRole('button', { name: '分享商品' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '登入以聯絡賣家或檢舉商品' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '在探索地圖定位此商品' })).not.toBeInTheDocument();
    expect(listeners.mock.calls.filter(call => call[0] === 'visibilitychange')).toHaveLength(1);
  });
  it('does not admit delayed data or old-owner actions after an account switch', async () => {
    let finish!: (value: unknown) => void;
    const auth = { ...anonymous, token: 'synthetic', isAuthenticated: true, user: { id: 3, phoneNumber: 'synthetic' } };
    vi.stubGlobal('fetch', vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValue(responseOk({ ...listing(), title: '新帳號看到的商品' })));
    const mounted = render(view('/listings/' + id, auth));
    mounted.rerender(view('/listings/' + id, { ...auth, token: 'synthetic-next', user: { id: 4, phoneNumber: 'synthetic-next' } }));
    await screen.findByRole('heading', { name: '新帳號看到的商品' }); await act(async () => finish(responseOk(listing())));
    expect(screen.queryByRole('heading', { name: '二手檯燈' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '管理我的商品' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '聯絡賣家／預約面交' })).toBeInTheDocument();
  });
  it('shows English public controls while keeping the original item, seller, area and price currency', async () => {
    localStorage.setItem('user-locale', 'en-US');
    vi.stubGlobal('fetch', vi.fn(async () => responseOk({ ...listing(), price: '0', status: 'RESERVED' })));
    mount('/listings/' + id);
    await screen.findByRole('heading', { name: '二手檯燈' });
    expect(screen.getByRole('heading', { name: 'Item description' })).toBeInTheDocument();
    expect(screen.getByText('九成新')).toBeInTheDocument();
    expect(screen.getByText('Seller: 賣家')).toBeInTheDocument();
    expect(screen.getByText('Free')).toBeInTheDocument();
    expect(screen.getByText('Reserved')).toBeInTheDocument();
    expect(screen.getByText(/臺北市中山區.*approximate area/)).toBeInTheDocument();
    expect(screen.getByText(/Taiwan time/)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '二手檯燈 item photo 1' })).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(screen.getByRole('link', { name: 'Sign in to contact the seller or report the item' })).toHaveAttribute('href', '/login?next=' + encodeURIComponent('/listings/' + id));
    expect(screen.getByRole('button', { name: 'Share item' })).toBeInTheDocument();
  });
  it('allows only one native share at a time and preserves the original text and version across a locale change', async () => {
    localStorage.setItem('user-locale', 'en-US');
    let finish!: () => void;
    const share = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    vi.stubGlobal('navigator', { share }); vi.stubGlobal('fetch', vi.fn(async () => responseOk({ ...listing(), price: '1250.50' })));
    mount('/listings/' + id); await screen.findByRole('heading', { name: '二手檯燈' });
    const button = screen.getByRole('button', { name: 'Share item' });
    fireEvent.click(button); fireEvent.click(button);
    expect(share).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Sharing…' })).toBeDisabled();
    localStorage.setItem('user-locale', 'zh-TW'); await act(async () => finish());
    expect(share).toHaveBeenCalledWith({ title: '二手檯燈｜NT$ 1,250.5', text: 'Take a look: 二手檯燈 | NT$ 1,250.5', url: `${window.location.origin}/listings/${id}?v=3` });
    expect(screen.getByRole('button', { name: '分享商品' })).toBeEnabled();
  });
  it('uses bounded English failure notices when saved locale cannot be read', async () => {
    vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => { throw new Error('PRIVATE_STORAGE_DETAIL'); });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":"PRIVATE_PROVIDER_DETAIL"}', { status: 500 })));
    mount('/listings/' + id);
    await screen.findByRole('heading', { name: 'This item can’t be read right now' });
    expect(screen.getByRole('button', { name: 'Reload item' })).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('PRIVATE_PROVIDER_DETAIL');
    expect(document.body.textContent).not.toContain('PRIVATE_STORAGE_DETAIL');
  });
  it('keeps rate limits distinct from missing goods and dispatches only a new explicit read after Retry-After', async () => {
    localStorage.setItem('user-locale', 'en-US'); vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-03T02:00:00Z'));
    const fetch = vi.fn().mockResolvedValueOnce(new Response('{"errorCode":"RATE_LIMIT_EXCEEDED","error":"PRIVATE_LIMIT_DETAIL"}', { status: 429, headers: { 'Retry-After': '120' } })).mockResolvedValue(responseOk(listing()));
    vi.stubGlobal('fetch', fetch);
    await act(async () => { mount('/listings/' + id); });
    expect(screen.getByText(/Requests are temporarily limited/)).toBeInTheDocument();
    expect(screen.queryByText('The item is no longer listed or the link is invalid')).not.toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Reload item' })));
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Reload item' })));
    expect(screen.getByRole('heading', { name: '二手檯燈' })).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1][1]).toMatchObject({ credentials: 'omit', cache: 'no-store', redirect: 'error' });
    expect(fetch.mock.calls[1][1].headers).not.toHaveProperty('Authorization');
    expect(document.body.textContent).not.toContain('PRIVATE_LIMIT_DETAIL');
  });
});
