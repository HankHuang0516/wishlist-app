import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import {webcrypto} from 'node:crypto';
import {formatManagerExpiry} from '../lib/sourceManagerApi';
import SourceManagerPage from './SourceManagerPage';
beforeEach(()=>{vi.stubGlobal('crypto',webcrypto);});afterEach(()=>vi.unstubAllGlobals());
const ok=(body:unknown,status=200)=>({ok:status<400,status,json:async()=>body});
// A logged-in session fixture: expiry stays ahead of the run date.
const sessionExpiry=()=>new Date(Date.now()+86_400_000).toISOString();
describe('restricted management UI',()=>{
 it('returns to management login after a remotely revoked cookie is refused',async()=>{vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(ok({expiresAt:sessionExpiry(),csrfToken:'synthetic-csrf',publishAllowed:false})).mockResolvedValueOnce(ok({errorCode:'MANAGER_SESSION_INVALID'},401)));render(<MemoryRouter initialEntries={['/manage/source-items/new']}><SourceManagerPage/></MemoryRouter>);fireEvent.click(await screen.findByRole('button',{name:'登出此登入'}));expect(await screen.findByLabelText('管理登入密碼')).toHaveAttribute('type','password');expect(screen.queryByText(/管理狀態：已登入/)).toBeNull();});
 it('shows absolute date and Taipei timezone without ambiguous month/day',()=>{expect(formatManagerExpiry('2027-01-10T00:00:00Z')).toBe('2027-01-10 08:00:00（Asia/Taipei，UTC+8）');});
 it('renders masked dedicated login, clears input and never stores the key',async()=>{
  const storage=vi.spyOn(Storage.prototype,'setItem');const fetch=vi.fn().mockResolvedValueOnce(ok({},401)).mockResolvedValueOnce(ok({expiresAt:sessionExpiry(),csrfToken:'synthetic-csrf',publishAllowed:false})).mockResolvedValue(ok({items:[],nextCursor:null}));vi.stubGlobal('fetch',fetch);
  render(<MemoryRouter initialEntries={['/manage/login']}><SourceManagerPage/></MemoryRouter>);
  const key=await screen.findByLabelText('管理登入密碼');expect(key).toHaveAttribute('type','password');fireEvent.change(key,{target:{value:'synthetic-only-secret'}});fireEvent.click(screen.getByRole('button',{name:'登入來源草稿管理'}));await screen.findByText(/管理登入期限/);expect(storage).not.toHaveBeenCalled();expect(fetch.mock.calls[1][1].credentials).toBe('same-origin');storage.mockRestore();
 });
 it('normal form has no publish or image-import control and never automatically supplies date or coordinates',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(ok({expiresAt:sessionExpiry(),csrfToken:'synthetic-csrf',publishAllowed:false})));
  render(<MemoryRouter initialEntries={['/manage/source-items/new']}><SourceManagerPage/></MemoryRouter>);
  expect(await screen.findByLabelText('名稱')).toHaveValue('');expect(screen.getByLabelText('名稱')).toBeRequired();expect(screen.getByLabelText('原始來源 URL')).toBeRequired();expect(screen.getByText('進階：位置、日期與證據（可稍後補齊）').closest('details')).not.toHaveAttribute('open');expect(screen.getByText(/管理狀態：已登入/)).toBeInTheDocument();expect(screen.getByLabelText('真實公共點緯度')).toHaveValue(null);expect(screen.getByLabelText('實際來源查核 UTC（不自動填今天）')).toHaveValue('');expect(screen.queryByRole('button',{name:/發布/})).toBeNull();expect(screen.getByRole('button',{name:'保存私人待審'})).toBeEnabled();
 });
});
