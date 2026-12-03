import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation, useNavigationType } from 'react-router-dom';
import { AuthContext, AuthProvider } from '../context/AuthContext';
import { persistSession, readSession } from '../lib/authSession';
import { getFullApiUrl } from '../config';
import SettingsPage from './SettingsPage';
import { parseProfileJournal } from '../lib/profileWeb';
import { privatePendingStore, PendingStoreError } from '../lib/webPendingStore';
const pending = vi.hoisted(() => new Map<string,string>());
vi.mock('../lib/webPendingStore',async importOriginal => ({ ...await importOriginal<typeof import('../lib/webPendingStore')>(), privatePendingStore: {
  get: vi.fn(async (key: string) => pending.get(key) ?? null), save: vi.fn(async (key: string,body: string) => { if (pending.has(key) && pending.get(key) !== body) throw new Error(); pending.set(key,body); }), clear: vi.fn(async (key:string,body:string) => { if (pending.get(key) !== body) return false; pending.delete(key); return true; })
} }));
const auth = { user: { id: 19, phoneNumber: 'fixture' }, token: 'fixture-session', login: vi.fn(), logout: vi.fn(), refreshUser: vi.fn(), isAuthenticated: true };
const profile = { id: 19, profileVersion: 0, name: '合成帳號', phoneNumber: 'fixture', nicknames: '合成暱稱', birthday: '1993-05-16', isPremium: false,
  isAvatarVisible: false, isRealNameVisible: false, isBirthdayVisible: false, isAddressVisible: false, isPhoneVisible: false, isEmailVisible: false, marketingEmailsEnabled: false };
const ok = (value: unknown) => ({ ok: true, status: 200, json: async () => value });
const view = (value = auth) => <MemoryRouter initialEntries={['/settings?section=profile']}><AuthContext.Provider value={value}><SettingsPage /></AuthContext.Provider></MemoryRouter>;
function LoginDestination() { const route=useLocation();return <output aria-label="Login destination">{route.pathname+route.search}</output>; }
const goSection=(section:string)=>{const back=screen.queryByRole('button',{name:/返回我的設定|Back to settings/});if(back)fireEvent.click(back);fireEvent.click(screen.getByRole('link',{name:section,exact:true}));};
const languageButton=(name:string)=>screen.getByRole('button',{name,hidden:true});
const routedSettings=()=> <MemoryRouter initialEntries={['/settings']}><AuthProvider><Routes><Route path="/settings" element={<SettingsPage/>}/><Route path="/login" element={<LoginDestination/>}/></Routes></AuthProvider></MemoryRouter>;
describe('actual settings and auth provider security navigation',()=>{
  it.each(['sessions-revoked','security-unconfirmed'])('keeps the %s result after the authenticated settings session unmounts',async notice=>{
    persistSession(localStorage,{token:'fixture-session',user:{id:19,phoneNumber:'fixture'}},getFullApiUrl());localStorage.setItem('pending-fixture','KEEP');let revoked=false;
    const fetcher=vi.fn(async(url:string,init?:RequestInit)=>{
      if(url.endsWith('/sessions/revoke')){revoked=true;return notice==='sessions-revoked'?ok({changed:true,requiresLogin:true}):{ok:false,status:503,json:async()=>({errorCode:'UNAVAILABLE'})};}
      if(revoked && url.endsWith('/users/me'))return {ok:false,status:401,json:async()=>({errorCode:'UNAUTHORIZED'})};
      return ok(profile);
    });vi.stubGlobal('fetch',fetcher);render(routedSettings());await screen.findByLabelText('暱稱');goSection('帳號安全');fireEvent.click(screen.getByRole('button',{name:'管理登入裝置',exact:true}));fireEvent.change(screen.getByLabelText('目前密碼'),{target:{value:'Synthetic123'}});fireEvent.click(screen.getByRole('button',{name:'撤銷所有裝置登入',exact:true}));
    expect(fetcher.mock.calls.filter(([url])=>url.endsWith('/sessions/revoke'))).toHaveLength(0);fireEvent.click(screen.getByRole('button',{name:'確認撤銷登入',exact:true}));
    await waitFor(()=>expect(screen.getByLabelText('Login destination')).toHaveTextContent('/login?security='+notice));
    expect(readSession(localStorage,getFullApiUrl())).toBeNull();expect(localStorage.getItem('pending-fixture')).toBe('KEEP');expect(fetcher.mock.calls.filter(([url])=>url.endsWith('/sessions/revoke'))).toHaveLength(1);
  });
  it('still returns an anonymous settings visit to login with its settings destination',async()=>{
    vi.stubGlobal('fetch',vi.fn());render(routedSettings());await waitFor(()=>expect(screen.getByLabelText('Login destination')).toHaveTextContent('/login?next=%2Fsettings'));expect(fetch).not.toHaveBeenCalled();
  });
});
it('freezes language reload during AI instruction acquisition without dispatching when advanced is closed',async()=>{
  let finish!:(value:unknown)=>void;const fetcher=vi.fn(async(url:string,init?:RequestInit)=>url.endsWith('/ai-prompt')?new Promise(resolve=>{finish=resolve;}):ok(url.endsWith('/feedback/test')?{userId:19,canSend:false}:profile));vi.stubGlobal('fetch',fetcher);
  render(view());await screen.findByLabelText('暱稱');expect(fetcher.mock.calls.some(([url])=>url.endsWith('/ai-prompt'))).toBe(false);goSection('權益與進階功能');const advanced=screen.getByText('進階功能').closest('details')!;advanced.open=true;fireEvent(advanced,new Event('toggle'));fireEvent.click(await screen.findByRole('button',{name:'一鍵複製 AI 指令'}));await waitFor(()=>expect(finish).toBeTypeOf('function'));expect(languageButton('English')).toBeDisabled();await act(async()=>finish({ok:false,status:503,json:async()=>({errorCode:'API_INTEGRATION_UNAVAILABLE'})}));await screen.findByText('結果未確認；重開不會自動建立或複製。');expect(languageButton('English')).toBeEnabled();expect(fetcher.mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(1);
});
it('opens diagnostics from backend admission and blocks language reload during the actual mail dispatch', async () => {
  let finish!: (value: unknown) => void;
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/feedback/test')) return init?.method === 'POST' ? new Promise(resolve => { finish = resolve; }) : ok({ userId:19,canSend:true });
    return ok(profile);
  }); vi.stubGlobal('fetch', fetcher);
  const originalTimeout = window.setTimeout.bind(window), reloads: unknown[] = [];
  vi.spyOn(window, 'setTimeout').mockImplementation((callback, delay, ...args) => { if (delay === 500) { reloads.push(callback); return 0; } return originalTimeout(callback, delay, ...args); });
  render(view()); await screen.findByLabelText('暱稱');
  expect(fetcher.mock.calls.some(([url]) => url.endsWith('/feedback/test'))).toBe(false);
  goSection('權益與進階功能');const advanced = screen.getByText('進階功能').closest('details')!; advanced.open = true; fireEvent(advanced, new Event('toggle'));
  fireEvent.click(await screen.findByRole('button', { name:'寄送測試郵件' })); await waitFor(() => expect(finish).toBeTypeOf('function'));
  expect(languageButton('English')).toBeDisabled(); fireEvent.click(languageButton('English')); expect(reloads).toHaveLength(0);
  await act(async () => finish(ok({ success:true,notificationStatus:'ACCEPTED' }))); await screen.findByText('郵件服務已接受測試請求；尚未確認收件匣送達。');
  expect(languageButton('English')).toBeEnabled(); expect(fetcher.mock.calls.filter(([,init]) => init?.method === 'POST')).toHaveLength(1); expect(pending.size).toBe(0);
});
beforeEach(() => {
  pending.clear(); localStorage.setItem('user-locale', 'zh-TW');
  vi.mocked(privatePendingStore.get).mockReset().mockImplementation(async key => pending.get(key) ?? null);
});
afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe('settings language preserves recoverable operations and unsent drafts', () => {
  it.each([
    ['en-US','Desktop browser','Install Web app (Desktop)','Look for the install icon'],
    ['en-US','Android','Install Web app (Android)','Choose Install app or Add to Home screen'],
    ['zh-TW','Android','安裝網頁 App (Android)','選擇「安裝應用程式」或「加入主畫面」'],
    ['en-US','iPhone','Install App (iOS)','Tap the Share button'],
    ['zh-TW','iPhone','安裝應用程式 (iOS)','點一下「分享」按鈕'],
  ])('installation help is readable for %s on %s',async(locale,agent,title,step)=>{
    localStorage.setItem('user-locale',locale);vi.spyOn(navigator,'userAgent','get').mockReturnValue(agent);
    vi.stubGlobal('fetch',vi.fn(async()=>ok(profile)));render(view());await screen.findByLabelText(locale==='zh-TW'?'暱稱':'Nicknames');
    goSection(locale==='zh-TW'?'權益與進階功能':'Benefits & advanced services');screen.getByText(locale==='zh-TW'?'進階功能':'More features').closest('details')!.setAttribute('open','');
    expect(screen.getByRole('heading',{name:title,exact:true})).toBeInTheDocument();
    expect(screen.getByText(new RegExp(step))).toBeInTheDocument();expect(document.body.textContent).not.toMatch(/pwa\./);
  });
  const preventReload = () => {
    const original=window.setTimeout.bind(window), reloads:unknown[]=[];
    vi.spyOn(window,'setTimeout').mockImplementation((handler,delay,...args)=>{
      if(delay===500){reloads.push(handler);return 0;}
      return original(handler,delay,...args);
    }); return reloads;
  };
  it('English profile, permissions and original features preserve typed private values', async () => {
    localStorage.setItem('user-locale','en-US');
    vi.stubGlobal('fetch',vi.fn(async()=>ok({...profile,realName:'使用者姓名',address:'使用者地址',email:'synthetic@example.invalid'})));
    render(view()); await screen.findByRole('heading',{name:'Personal profile'});
    expect(screen.getByLabelText('Real Name')).toHaveValue('使用者姓名');
    expect(screen.getByLabelText('Email')).toBeDisabled(); expect(screen.getByLabelText('Phone Number')).toBeDisabled();
    expect(screen.getByText('Phone Hidden · Email Hidden')).toBeInTheDocument();
    for(const label of ['Show real name','Show birthday','Show delivery address','Show phone number','Show email address'])expect(screen.getByRole('button',{name:label,hidden:true})).toBeInTheDocument();
    goSection('Benefits & advanced services');expect(screen.getByRole('link',{name:'My listings · View and manage',hidden:true})).toHaveAttribute('href','/my-listings');
    expect(screen.getByRole('button',{name:'Upload avatar',hidden:true})).toHaveAttribute('tabindex','0');
    expect(screen.getByText('More features').closest('details')).not.toHaveAttribute('open');
    goSection('Account security');expect(screen.getByRole('button',{name:'Manage signed-in devices'})).toBeInTheDocument();
  });
  it('blocked optional locale storage still renders safely and a failed write leaves buttons usable',async()=>{
    const read=vi.spyOn(window.localStorage,'getItem').mockImplementation(()=>{throw new Error('unavailable');});
    vi.stubGlobal('fetch',vi.fn(async()=>ok(profile)));render(view());await screen.findByRole('heading',{name:'Personal profile'});
    read.mockRestore(); localStorage.setItem('user-locale','en-US');
    vi.spyOn(window.localStorage,'setItem').mockImplementation(()=>{throw new Error('unavailable');});
    const reloads=preventReload(); fireEvent.click(languageButton('繁體中文'));
    await screen.findByText('Your language preference could not be saved. The current language is retained. Retry later.');
    expect(languageButton('English')).toBeEnabled();expect(reloads).toHaveLength(0);
    expect(localStorage.getItem('user-locale')).toBe('en-US');
  });
  it('an unsent draft blocks reload without sending or discarding that text',async()=>{
    const fetcher=vi.fn(async(_url:string,_init?:RequestInit)=>ok(profile));vi.stubGlobal('fetch',fetcher);const reloads=preventReload();render(view());
    const address=await screen.findByLabelText('寄送地址'); fireEvent.change(address,{target:{value:'保留未保存地址'}});
    fireEvent.click(languageButton('English'));await screen.findByText(/請先完成保存/);
    expect(address).toHaveValue('保留未保存地址'); expect(localStorage.getItem('user-locale')).toBe('zh-TW'); expect(reloads).toHaveLength(0);
    expect(fetcher.mock.calls.every(call=>call[1]?.method!=='POST')).toBe(true);
  });
  it('active persistence blocks locale switching before HTTP, then an unknown journal allows GET-only English recovery',async()=>{
    let persist!:()=>void,receipt:unknown;
    vi.mocked(privatePendingStore.save).mockImplementationOnce((key,raw)=>new Promise<void>(resolve=>{persist=()=>{pending.set(key,raw);resolve();};}));
    const fetcher=vi.fn(async(url:string,init?:RequestInit)=>{
      if(init?.method==='POST'){const journal=await parseProfileJournal([...pending.values()][0]);receipt={receipt:{clientActionId:journal.clientActionId,requestHash:journal.requestHash,state:'APPLIED',appliedVersion:1,createdAt:new Date().toISOString()},profile:{...profile,profileVersion:1,nicknames:'原文暱稱'}};throw new Error('lost reply');}
      return ok(url.includes('/profile-operations/')?receipt:profile);
    });vi.stubGlobal('fetch',fetcher);const reloads=preventReload();const mounted=render(view());
    const input=await screen.findByLabelText('暱稱');fireEvent.change(input,{target:{value:'原文暱稱'}});fireEvent.blur(input);
    await waitFor(()=>expect(persist).toBeTypeOf('function'));expect(languageButton('English')).toBeDisabled();
    expect(fetcher.mock.calls.filter(call=>call[1]?.method==='POST')).toHaveLength(0);expect(reloads).toHaveLength(0);
    await act(async()=>persist());await screen.findByText(/尚未確認儲存結果/);const raw=[...pending.values()][0];
    fireEvent.click(languageButton('English'));expect(reloads).toHaveLength(1);expect([...pending.values()][0]).toBe(raw);
    expect(screen.getByLabelText('Nicknames')).toBeDisabled();mounted.unmount();render(view());
    await screen.findByText('The server confirmed the save.');expect(screen.getByLabelText('Nicknames')).toHaveValue('原文暱稱');
    expect(fetcher.mock.calls.filter(call=>call[1]?.method==='POST')).toHaveLength(1);expect(pending.size).toBe(0);
  });
  it('an unrelated unsent draft still blocks locale switching when another change has a journal',async()=>{
    vi.stubGlobal('fetch',vi.fn(async(_url:string,init?:RequestInit)=>{if(init?.method==='POST')throw new Error('lost');return ok(profile);}));
    const reloads=preventReload();render(view());const input=await screen.findByLabelText('暱稱');fireEvent.change(screen.getByLabelText('寄送地址'),{target:{value:'沒有保存的地址'}});
    fireEvent.change(input,{target:{value:'已保存的草稿'}});fireEvent.blur(input);await screen.findByText(/尚未確認儲存結果/);
    fireEvent.click(languageButton('English'));await screen.findByText(/請先完成保存/);expect(reloads).toHaveLength(0);expect(pending.size).toBe(1);
    expect(screen.getByLabelText('寄送地址')).toHaveValue('沒有保存的地址');
  });
  it('unexpected pre-persist failure freezes autosave without exposing implementation details',async()=>{
    localStorage.setItem('user-locale','en-US');vi.mocked(privatePendingStore.save).mockRejectedValueOnce(new Error('private implementation detail'));
    const fetcher=vi.fn(async(_url:string,_init?:RequestInit)=>ok(profile));vi.stubGlobal('fetch',fetcher);render(view());const input=await screen.findByLabelText('Nicknames');
    fireEvent.change(input,{target:{value:'保留文字'}});fireEvent.blur(input);await screen.findByText('Saving failed; nothing was sent. Keep your text, then retry safe reading.');
    expect(input).toBeDisabled();expect(input).toHaveValue('保留文字');expect(screen.queryByText('private implementation detail')).not.toBeInTheDocument();
    expect(fetcher.mock.calls.filter(call=>call[1]?.method==='POST')).toHaveLength(0);
  });
  it('English validation retains the invalid draft and does not send or allow a reload',async()=>{
    localStorage.setItem('user-locale','en-US'); const fetcher=vi.fn(async(_url:string,_init?:RequestInit)=>ok(profile));vi.stubGlobal('fetch',fetcher);
    const reloads=preventReload();render(view());const input=await screen.findByLabelText('Nicknames');
    fireEvent.change(input,{target:{value:'a,b,c,d,e,f'}});fireEvent.blur(input);await screen.findByText('Use up to 5 nicknames, each no longer than 50 characters.');
    expect(input).toBeEnabled();expect(input).toHaveValue('a,b,c,d,e,f');fireEvent.click(languageButton('繁體中文'));
    await screen.findByText(/Language switching is paused/);expect(reloads).toHaveLength(0);expect(fetcher.mock.calls.filter(call=>call[1]?.method==='POST')).toHaveLength(0);
  });
  it('English avatar upload blocks reload while active and preserves an unknown reminder across language change',async()=>{
    localStorage.setItem('user-locale','en-US');let fail!:(error:Error)=>void;
    const fetcher=vi.fn(async(_url:string,init?:RequestInit)=>init?.method==='POST'?new Promise((_resolve,reject)=>{fail=reject;}):ok(profile));vi.stubGlobal('fetch',fetcher);
    const reloads=preventReload();render(view());const upload=await screen.findByRole('button',{name:'Upload avatar'});
    fireEvent.change(upload.querySelector('input[type=file]')!,{target:{files:[new File(['synthetic image'],'fixture.png',{type:'image/png'})]}});
    await waitFor(()=>expect(fail).toBeTypeOf('function'));expect(languageButton('繁體中文')).toBeDisabled();expect(reloads).toHaveLength(0);
    await act(async()=>fail(new Error('lost reply')));await screen.findByText('The avatar upload is unconfirmed; the server may have saved it. Read the current avatar. Nothing is resent automatically.');
    const journal=[...pending.values()][0];fireEvent.click(languageButton('繁體中文'));expect(reloads).toHaveLength(1);expect([...pending.values()][0]).toBe(journal);
    expect(fetcher.mock.calls.filter(call=>call[1]?.method==='POST')).toHaveLength(1);
  });
  it('pending security confirmation disables language switching until rejection clears credentials',async()=>{
    localStorage.setItem('user-locale','en-US');let finish!:(value:unknown)=>void;vi.spyOn(window,'confirm').mockReturnValue(true);
    vi.stubGlobal('fetch',vi.fn(async(_url:string,init?:RequestInit)=>init?.method==='POST'?new Promise(resolve=>{finish=resolve;}):ok(profile)));
    const reloads=preventReload();render(view());await screen.findByRole('heading',{name:'Personal profile'});goSection('Account security');fireEvent.click(screen.getByRole('button',{name:'Manage signed-in devices'}));
    fireEvent.change(screen.getByLabelText('Current password'),{target:{value:'Synthetic123'}});fireEvent.click(screen.getByRole('button',{name:'Revoke all device sessions'}));
    expect(languageButton('繁體中文')).toBeDisabled();expect(reloads).toHaveLength(0);
    expect(screen.getByRole('dialog')).toHaveTextContent('including this device');expect(finish).toBeUndefined();
    fireEvent.click(screen.getByRole('button',{name:'Confirm session revocation',exact:true}));
    await waitFor(()=>expect(finish).toBeTypeOf('function'));
    expect(languageButton('繁體中文')).toBeDisabled();expect(window.confirm).not.toHaveBeenCalled();
    await act(async()=>finish({ok:false,status:401,json:async()=>({errorCode:'INVALID_CREDENTIALS'})}));await screen.findByText('The current password is incorrect. No changes are confirmed.');
    expect(languageButton('繁體中文')).toBeEnabled();expect(screen.getByLabelText('Current password')).toHaveValue('');
  });
});
describe('settings hub retains web-only functionality while adding app actions', () => {
  it('has one birthday field and accessible visibility labels alongside app and legacy entries', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ok(url.endsWith('/availability') ? { freeMonthlyLimit: 3, freeUsedThisMonth: 1, permanentCreditsRemaining: 0, paidPurchasesAvailable: false }
      : url.endsWith('/ai-usage') ? { used: 1, limit: 3, isUnlimited: false } : profile)));
    render(view()); await screen.findByRole('heading', { name: '個人資料' });
    const contact = screen.getByText('聯絡資料與公開權限').closest('details')!;
    expect(contact).not.toHaveAttribute('open');
    expect(contact.querySelector('summary')).toHaveTextContent('手機隱藏 · 信箱隱藏');
    contact.setAttribute('open', '');
    expect(screen.getAllByLabelText('生日')).toHaveLength(1);
    for (const label of ['公開生日', '公開手機號碼', '公開真實姓名', '公開電子信箱', '公開寄送地址']) expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    goSection('個人資料');fireEvent.click(screen.getByRole('button',{name:/返回我的設定/}));expect(screen.getByRole('link', { name: /我的商品 · 閱覽與管理/ })).toHaveAttribute('href', '/my-listings');
    expect(screen.getByRole('link', { name: /刊登好物/ })).toHaveAttribute('href', '/sell');
    expect(screen.getByRole('link', { name: /通知設定/ })).toHaveAttribute('href', '/settings/notifications');
    goSection('權益與進階功能');const advanced = screen.getByText('進階功能').closest('details')!;
    expect(advanced).not.toHaveAttribute('open'); advanced.open = true; fireEvent(advanced, new Event('toggle'));
    expect(screen.getByRole('link', { name: /查看贊助與購買紀錄/ })).toHaveAttribute('href', '/purchase-history');
    expect(screen.getByRole('link', { name: /查看贊助與購買紀錄/ }).querySelector('button')).toBeNull();
    expect((await screen.findByRole('link', { name: /查看 API 文件/ })).querySelector('button')).toBeNull();
    expect(await screen.findByRole('button', { name: /一鍵複製 AI 指令/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '上傳大頭照', hidden:true })).toHaveAttribute('tabindex', '0');
  });
  it('keeps a visible camera affordance and opens the photo chooser from Enter and Space, not from focus', async () => {
    const fetcher = vi.fn(async (url: string, _init?: RequestInit) => ok(url.endsWith('/availability') ? { freeMonthlyLimit: 3, freeUsedThisMonth: 1, permanentCreditsRemaining: 0, paidPurchasesAvailable: false } : profile));
    vi.stubGlobal('fetch', fetcher);
    render(view());
    const upload = await screen.findByRole('button', { name: '上傳大頭照' });
    expect(upload).toHaveClass('settings-avatar-upload');
    expect(upload.querySelector('span[aria-hidden="true"] svg')).toBeInTheDocument();
    const chooser = upload.querySelector('input[type="file"]') as HTMLInputElement;
    const click = vi.spyOn(chooser, 'click');
    upload.focus(); expect(click).not.toHaveBeenCalled();
    fireEvent.keyDown(upload, { key: 'Enter' });
    expect(click).toHaveBeenCalledOnce();
    fireEvent.keyDown(upload, { key: ' ' });
    expect(click).toHaveBeenCalledTimes(2);
    fireEvent.click(upload);
    expect(click).toHaveBeenCalledTimes(3);
    expect(fetcher.mock.calls.every(([, init]) => !(init as RequestInit | undefined)?.method)).toBe(true);
  });
  it('does not show nickname saved just because a field blurred before an HTTP acknowledgement', async () => {
    let ack!: (value: unknown) => void;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => init?.method === 'POST' ? new Promise(resolve => { ack = resolve; }) : ok(url.endsWith('/availability') ? { freeMonthlyLimit: 3, freeUsedThisMonth: 1, permanentCreditsRemaining: 0, paidPurchasesAvailable: false } : profile)));
    render(view()); const input = await screen.findByLabelText('暱稱');
    fireEvent.change(input, { target: { value: '新暱稱' } }); fireEvent.blur(input);
    expect(document.getElementById('nickname-saved')).toHaveClass('opacity-0');
    await screen.findByText('正在保存與確認…');
    await vi.waitFor(() => expect(ack).toBeTypeOf('function'));
    const journal = await parseProfileJournal([...pending.values()][0]);
    await act(async () => ack(ok({receipt:{clientActionId:journal.clientActionId,requestHash:journal.requestHash,state:'APPLIED',appliedVersion:1,createdAt:new Date().toISOString()},profile:{ ...profile, profileVersion:1,nicknames:'新暱稱' }})));
    await vi.waitFor(() => expect(document.getElementById('nickname-saved')).toHaveClass('opacity-100'));
  });
  it('does not render private profile responses from a previous account', async () => {
    const old: ((value: unknown) => void)[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      if ((init?.headers as Record<string, string>).Authorization === 'Bearer fixture-session') return new Promise(resolve => old.push(resolve));
      return ok({ ...profile, id: 20, name: '新合成帳號', nicknames: '新暱稱' });
    }));
    const mounted = render(view()); mounted.rerender(view({ ...auth, user: { id: 20, phoneNumber: 'other' }, token: 'other-session' }));
    await screen.findByDisplayValue('新暱稱');
    await act(async () => old.forEach(resolve => resolve(ok(profile))));
    expect(screen.queryByText(/^姓名: 合成帳號$/)).not.toBeInTheDocument(); expect(screen.getByDisplayValue('新暱稱')).toBeInTheDocument();
  });
  it('preserves an unsent address draft when another field receives an acknowledgement',async()=>{
    let ack!:(value:unknown)=>void;
    vi.stubGlobal('fetch',vi.fn(async(_url:string,init?:RequestInit)=>init?.method==='POST'?new Promise(resolve=>{ack=resolve;}):ok(profile)));
    render(view());const nickname=await screen.findByLabelText('暱稱'),address=screen.getByLabelText('寄送地址');
    fireEvent.change(address,{target:{value:'未提交地址'}});fireEvent.change(nickname,{target:{value:'新暱稱'}});fireEvent.blur(nickname);
    await vi.waitFor(()=>expect(ack).toBeTypeOf('function'));
    const journal=await parseProfileJournal([...pending.values()][0]);
    await act(async()=>ack(ok({receipt:{clientActionId:journal.clientActionId,requestHash:journal.requestHash,state:'APPLIED',appliedVersion:1,createdAt:new Date().toISOString()},profile:{...profile,profileVersion:1,nicknames:'新暱稱',address:null}})));
    await screen.findByText('後台已確認儲存。');expect(screen.getByLabelText('寄送地址')).toHaveValue('未提交地址');
  });
  it('email remains editable while typing, and locks only after the first email is acknowledged',async()=>{
    let ack!:(value:unknown)=>void;
    vi.stubGlobal('fetch',vi.fn(async(_url:string,init?:RequestInit)=>init?.method==='POST'?new Promise(resolve=>{ack=resolve;}):ok({...profile,email:null})));
    render(view());const email=await screen.findByLabelText('電子信箱');
    fireEvent.change(email,{target:{value:'a'}});expect(email).not.toBeDisabled();
    fireEvent.change(email,{target:{value:'synthetic@example.invalid'}});expect(email).not.toBeDisabled();fireEvent.blur(email);
    await vi.waitFor(()=>expect(ack).toBeTypeOf('function'));const journal=await parseProfileJournal([...pending.values()][0]);
    await act(async()=>ack(ok({receipt:{clientActionId:journal.clientActionId,requestHash:journal.requestHash,state:'APPLIED',appliedVersion:1,createdAt:new Date().toISOString()},profile:{...profile,profileVersion:1,email:'synthetic@example.invalid'}})));
    await screen.findByText('後台已確認儲存。');expect(screen.getByLabelText('電子信箱')).toBeDisabled();
  });
  it('reopen after lost ACK only reads the original receipt and never sends a second POST',async()=>{
    let receipt:unknown;
    const fetcher=vi.fn(async(url:string,init?:RequestInit)=>{
      if(init?.method==='POST'){const journal=await parseProfileJournal([...pending.values()][0]);receipt={receipt:{clientActionId:journal.clientActionId,requestHash:journal.requestHash,state:'APPLIED',appliedVersion:1,createdAt:new Date().toISOString()},profile:{...profile,profileVersion:1,nicknames:'失聯後確認'}};throw new Error('lost ACK');}
      return ok(url.includes('/profile-operations/')?receipt:profile);
    });vi.stubGlobal('fetch',fetcher);
    const mounted=render(view());const input=await screen.findByLabelText('暱稱');fireEvent.change(input,{target:{value:'失聯後確認'}});fireEvent.blur(input);
    await screen.findByText('尚未確認儲存結果；請查核原回執，或明確重試同一操作。');expect(input).toBeDisabled();
    mounted.unmount();render(view());await screen.findByText('後台已確認儲存。');
    expect(screen.getByLabelText('暱稱')).toHaveValue('失聯後確認');expect(fetcher.mock.calls.filter(call=>call[1]?.method==='POST')).toHaveLength(1);expect(pending.size).toBe(0);
  });
  it('rejects corrupt restore data and unreadable storage without sending a mutation',async()=>{
    // Profile and avatar scope hashes resolve independently. Fault the actual
    // profile read rather than whichever feature happens to call get first.
    vi.mocked(privatePendingStore.get).mockImplementation(async key => {
      if (key.endsWith('.profile')) throw new PendingStoreError();
      return pending.get(key) ?? null;
    });
    const fetcher=vi.fn(async()=>ok(profile));vi.stubGlobal('fetch',fetcher);render(view());
    await screen.findByText(/無法安全讀取帳號資料/);expect(fetcher.mock.calls.every(call=>(call[1] as RequestInit|undefined)?.method!=='POST')).toBe(true);
  });
  it('conflict keeps the local draft but updates the baseline revision; no automatic retry',async()=>{
    const fetcher=vi.fn(async(_url:string,init?:RequestInit)=>{
      if(init?.method!=='POST')return ok(profile);
      const journal=await parseProfileJournal([...pending.values()][0]);return ok({receipt:{clientActionId:journal.clientActionId,requestHash:journal.requestHash,state:'CONFLICT',appliedVersion:null,createdAt:new Date().toISOString()},profile:{...profile,profileVersion:1,nicknames:'其他分頁'}});
    });vi.stubGlobal('fetch',fetcher);render(view());const input=await screen.findByLabelText('暱稱');fireEvent.change(input,{target:{value:'保留草稿'}});fireEvent.blur(input);
    await screen.findByText(/資料已被其他操作更新/);await vi.waitFor(()=>expect(input).not.toBeDisabled());
    expect(input).toHaveValue('保留草稿');expect(fetcher.mock.calls.filter(call=>call[1]?.method==='POST')).toHaveLength(1);expect(document.getElementById('nickname-saved')).toHaveClass('opacity-0');
  });
  it('StrictMode remount does not adopt the previous lifecycle response when it arrives last',async()=>{
    let initial!:(value:unknown)=>void,reads=0;
    vi.stubGlobal('fetch',vi.fn(async(url:string)=>{
      if(url.endsWith('/users/me')&&++reads===1)return new Promise(resolve=>{initial=resolve;});
      return ok({...profile,profileVersion:2,nicknames:'目前資料'});
    }));
    const first = render(<StrictMode>{view()}</StrictMode>);
    // Recovery is asynchronous, so StrictMode may cancel its first effect
    // before it ever calls fetch. Establish an actual pending old request
    // before remounting instead of relying on that scheduler ordering.
    await waitFor(() => expect(initial).toBeTypeOf('function'));
    first.unmount();
    render(<StrictMode>{view()}</StrictMode>);await screen.findByDisplayValue('目前資料');
    await act(async()=>initial(ok(profile)));expect(screen.getByLabelText('暱稱')).toHaveValue('目前資料');
  });
  it('storage write failure prevents HTTP and freezes further autosave until recovery',async()=>{
    vi.mocked(privatePendingStore.save).mockRejectedValueOnce(new PendingStoreError());
    const fetcher=vi.fn(async(_url:string,_init?:RequestInit)=>ok(profile));vi.stubGlobal('fetch',fetcher);render(view());
    const input=await screen.findByLabelText('暱稱');fireEvent.change(input,{target:{value:'不可送出'}});fireEvent.blur(input);
    await screen.findByText(/無法安全保存或恢復待確認操作/);expect(input).toBeDisabled();expect(fetcher.mock.calls.filter(call=>call[1]?.method==='POST')).toHaveLength(0);
  });
  it('acknowledged cleanup failure offers cleanup only, without downgrading to resend',async()=>{
    vi.mocked(privatePendingStore.clear).mockRejectedValueOnce(new PendingStoreError());
    const fetcher=vi.fn(async(_url:string,init?:RequestInit)=>{
      if(init?.method!=='POST')return ok(profile);
      const journal=await parseProfileJournal([...pending.values()][0]);return ok({receipt:{clientActionId:journal.clientActionId,requestHash:journal.requestHash,state:'APPLIED',appliedVersion:1,createdAt:new Date().toISOString()},profile:{...profile,profileVersion:1,nicknames:'確認後清理'}});
    });vi.stubGlobal('fetch',fetcher);render(view());const input=await screen.findByLabelText('暱稱');fireEvent.change(input,{target:{value:'確認後清理'}});fireEvent.blur(input);
    await screen.findByText(/後台原操作已確認，但本機恢復標記尚未清理/);expect(screen.queryByRole('button',{name:'重試同一儲存操作'})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'重試清理恢復標記'}));await vi.waitFor(()=>expect(input).not.toBeDisabled());expect(fetcher.mock.calls.filter(call=>call[1]?.method==='POST')).toHaveLength(1);
  });
  it('cancellation requires an explicit second step and an authoritative terminal receipt',async()=>{
    const fetcher=vi.fn(async(url:string,init?:RequestInit)=>{
      if(init?.method!=='POST')return ok(profile);
      if(!url.endsWith('/abandon'))throw new Error('no ACK');
      const journal=await parseProfileJournal([...pending.values()][0]);return ok({receipt:{clientActionId:journal.clientActionId,requestHash:journal.requestHash,state:'ABANDONED',appliedVersion:null,createdAt:new Date().toISOString()},profile});
    });vi.stubGlobal('fetch',fetcher);render(view());const input=await screen.findByLabelText('暱稱');fireEvent.change(input,{target:{value:'取消但保留草稿'}});fireEvent.blur(input);
    await screen.findByText(/尚未確認儲存結果/);fireEvent.click(screen.getByRole('button',{name:'安全取消原操作'}));
    expect(fetcher.mock.calls.some(call=>call[0].endsWith('/abandon'))).toBe(false);
    fireEvent.click(screen.getByRole('button',{name:'保留原操作'}));expect(input).toBeDisabled();
    fireEvent.click(screen.getByRole('button',{name:'安全取消原操作'}));fireEvent.click(screen.getByRole('button',{name:'確認停止原操作'}));
    await screen.findByText(/原操作已安全取消/);await vi.waitFor(()=>expect(input).not.toBeDisabled());expect(input).toHaveValue('取消但保留草稿');
    const body=JSON.parse(fetcher.mock.calls.find(call=>call[0].endsWith('/abandon'))![1]!.body as string);expect(Object.keys(body)).toEqual(['requestHash']);
  });
});
// Owner rule (Hank, 2026-12-03): a section's Back goes back to the settings home that opened it rather than adding
// another settings entry; a section opened directly replaces itself with the settings home.
describe('settings section Back returns to the previous step',()=>{
  function Where(){const route=useLocation(),type=useNavigationType();return <output aria-label="where">{route.pathname+route.search+' '+type}</output>;}
  const routed=(entries:string[])=><MemoryRouter initialEntries={entries}><AuthContext.Provider value={auth}><Where/><SettingsPage/></AuthContext.Provider></MemoryRouter>;
  it('goes back to the settings home it came from',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>ok(profile)));render(routed(['/settings']));
    fireEvent.click(await screen.findByRole('link',{name:'語言與顯示',exact:true}));expect(screen.getByLabelText('where')).toHaveTextContent('/settings?section=language PUSH');
    fireEvent.click(screen.getByRole('button',{name:/返回我的設定/}));expect(screen.getByLabelText('where')).toHaveTextContent('/settings POP');
  });
  it('opened directly, replaces itself with the settings home',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>ok(profile)));render(routed(['/settings?section=language']));
    fireEvent.click(await screen.findByRole('button',{name:/返回我的設定/}));expect(screen.getByLabelText('where')).toHaveTextContent('/settings REPLACE');
  });
});

describe('avatar upload recovery distinguishes current state from an original receipt',()=>{
  const photo=()=>new File(['synthetic image'],'avatar.png',{type:'image/png'});
  const choose=async()=>{ const button=await screen.findByRole('button',{name:'上傳大頭照'}); await waitFor(()=>expect(button).toHaveAttribute('aria-disabled','false')); return button.querySelector('input[type="file"]')!; };
  it('persists before upload and restores an unknown reply without a second POST',async()=>{
    const fetcher=vi.fn(async(_url:string,init?:RequestInit)=>{if(init?.method==='POST'){expect(pending.size).toBe(1);throw new Error('lost ACK');}return ok({...profile,avatarUrl:'/uploads/new.png'});});
    vi.stubGlobal('fetch',fetcher);const mounted=render(view());fireEvent.change(await choose(),{target:{files:[photo()]}});
    await screen.findByText(/後台可能已保存/);expect(screen.getByRole('button',{name:'上傳大頭照'})).toHaveAttribute('aria-disabled','true');
    mounted.unmount();render(view());await screen.findByText(/上次大頭照上傳結果尚未確認/);
    expect(fetcher.mock.calls.filter(call=>call[1]?.method==='POST')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button',{name:'查核目前大頭照'}));await screen.findByText(/此查核無法證明原上傳是否完成/);
    expect(screen.getByAltText('大頭照')).toHaveAttribute('src',expect.stringContaining('/uploads/new.png'));expect(pending.size).toBe(1);
    fireEvent.click(screen.getByRole('button',{name:'清除本機上傳提醒'}));expect(pending.size).toBe(1);
    fireEvent.click(screen.getByRole('button',{name:'保留提醒'}));expect(pending.size).toBe(1);
    fireEvent.click(screen.getByRole('button',{name:'清除本機上傳提醒'}));fireEvent.click(screen.getByRole('button',{name:'確認只清除提醒'}));
    await screen.findByText(/這不會取消原請求/);expect(pending.size).toBe(0);expect(fetcher.mock.calls.filter(call=>call[1]?.method==='POST')).toHaveLength(1);
  });
  it('unreadable persistence prevents upload',async()=>{
    const fetcher=vi.fn(async(_url:string,_init?:RequestInit)=>ok(profile));vi.stubGlobal('fetch',fetcher);render(view());const input=await choose();
    vi.mocked(privatePendingStore.save).mockRejectedValueOnce(new PendingStoreError());fireEvent.change(input,{target:{files:[photo()]}});
    await screen.findByText(/尚未上傳/);expect(fetcher.mock.calls.every(call=>call[1]?.method!=='POST')).toBe(true);
  });
  it('invalid acknowledgement URL stays unknown and is never rendered',async()=>{
    vi.stubGlobal('fetch',vi.fn(async(_url:string,init?:RequestInit)=>ok(init?.method==='POST'?{avatarUrl:'javascript:alert(1)'}:profile)));
    render(view());fireEvent.change(await choose(),{target:{files:[photo()]}});await screen.findByText(/後台可能已保存/);expect(screen.queryByAltText('大頭照')).not.toBeInTheDocument();expect(pending.size).toBe(1);
  });
  it('a late old-account upload reply cannot update the new account or erase old evidence',async()=>{
    let ack!:(value:unknown)=>void;
    vi.stubGlobal('fetch',vi.fn(async(_url:string,init?:RequestInit)=>init?.method==='POST'?new Promise(resolve=>{ack=resolve;}):ok({...profile,id:(init?.headers as Record<string,string>).Authorization==='Bearer other-session'?20:19})));
    const mounted=render(view());fireEvent.change(await choose(),{target:{files:[photo()]}});await waitFor(()=>expect(ack).toBeTypeOf('function'));
    mounted.rerender(view({...auth,user:{id:20,phoneNumber:'other'},token:'other-session'}));await choose();
    await act(async()=>ack(ok({avatarUrl:'/uploads/old-account.png'})));expect(screen.queryByAltText('大頭照')).not.toBeInTheDocument();expect(pending.size).toBe(1);
  });
  it('failed current-state GET cannot enable clearing or another upload',async()=>{
    let failRead=false;
    vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{if(init?.method==='POST')throw new Error('no ACK');if(failRead&&url.endsWith('/users/me'))throw new Error('503');return ok(profile);}));
    render(view());fireEvent.change(await choose(),{target:{files:[photo()]}});await screen.findByText(/後台可能已保存/);failRead=true;
    fireEvent.click(screen.getByRole('button',{name:'查核目前大頭照'}));await screen.findByText(/無法查核目前大頭照/);expect(screen.queryByRole('button',{name:'清除本機上傳提醒'})).not.toBeInTheDocument();expect(pending.size).toBe(1);
  });
  it('cleanup failure retains a reminder and clearing never retransmits',async()=>{
    const fetcher=vi.fn(async(_url:string,init?:RequestInit)=>ok(init?.method==='POST'?{avatarUrl:'/uploads/accepted.png'}:profile));vi.stubGlobal('fetch',fetcher);render(view());
    const input=await choose();vi.mocked(privatePendingStore.clear).mockRejectedValueOnce(new PendingStoreError());fireEvent.change(input,{target:{files:[photo()]}});await screen.findByText(/上傳已回覆成功，但本機提醒未清理/);
    fireEvent.click(screen.getByRole('button',{name:'查核目前大頭照'}));await screen.findByText(/此查核無法證明原上傳/);fireEvent.click(screen.getByRole('button',{name:'清除本機上傳提醒'}));fireEvent.click(screen.getByRole('button',{name:'確認只清除提醒'}));await screen.findByText(/這不會取消原請求/);expect(fetcher.mock.calls.filter(call=>call[1]?.method==='POST')).toHaveLength(1);
  });
  it('same-turn double selection sends only once',async()=>{
    let ack!:(value:unknown)=>void;const fetcher=vi.fn(async(_url:string,init?:RequestInit)=>init?.method==='POST'?new Promise(resolve=>{ack=resolve;}):ok(profile));vi.stubGlobal('fetch',fetcher);render(view());const input=await choose();
    fireEvent.change(input,{target:{files:[photo()]}});fireEvent.change(input,{target:{files:[photo()]}});await waitFor(()=>expect(ack).toBeTypeOf('function'));expect(fetcher.mock.calls.filter(call=>call[1]?.method==='POST')).toHaveLength(1);await act(async()=>ack(ok({avatarUrl:'/uploads/accepted.png'})));await screen.findByText('後台已回覆大頭照上傳成功。');expect(pending.size).toBe(0);
  });
  it('a newer tab marker is not cleared by the old acknowledgement',async()=>{
    let ack!:(value:unknown)=>void;vi.stubGlobal('fetch',vi.fn(async(_url:string,init?:RequestInit)=>init?.method==='POST'?new Promise(resolve=>{ack=resolve;}):ok(profile)));render(view());fireEvent.change(await choose(),{target:{files:[photo()]}});await waitFor(()=>expect(ack).toBeTypeOf('function'));
    const key=[...pending.keys()][0], newer=JSON.stringify({version:1,id:crypto.randomUUID()});pending.set(key,newer);await act(async()=>ack(ok({avatarUrl:'/uploads/accepted.png'})));await screen.findByText(/本機提醒仍存在/);expect(pending.get(key)).toBe(newer);
  });
});
