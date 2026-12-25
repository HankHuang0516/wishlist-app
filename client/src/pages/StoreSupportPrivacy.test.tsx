import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation, useNavigationType } from 'react-router-dom';
import { AuthContext } from '../context/AuthContext';
import PrivacyPolicy from './PrivacyPolicy';
import SupportPage from './SupportPage';
import TermsOfUse from './TermsOfUse';
import Register from './Register';

const auth = { user: null, token: null, login: vi.fn(), logout: vi.fn(), refreshUser: vi.fn(), isAuthenticated: false };

afterEach(() => {localStorage.clear();vi.restoreAllMocks();});

describe('store-facing support and privacy pages', () => {
  it.each([PrivacyPolicy,TermsOfUse])('keeps legal content and a named 44px back action usable when locale storage fails',Page=>{
    vi.spyOn(localStorage,'getItem').mockImplementation(()=>{throw Error('storage unavailable');});render(<MemoryRouter><Page/></MemoryRouter>);
    expect(screen.getByRole('button',{name:'Go back'})).toHaveClass('min-h-11','min-w-11');expect(screen.getByRole('heading',{level:1}).textContent).not.toMatch(/[\u4e00-\u9fff]/);
  });
  // The date under the terms stayed at 2026-10-03 through three later changes. Whoever changes the wording meets this and changes the
  // date (both languages) with it, then the number of characters and the sum here.
  it.each([['zh-TW','使用條款 (Terms of Use)','最後更新日期：2026-12-24',1336,296597],['en-US','Terms of Use','Last updated: 2026-12-24',3853,555667]])('dates the terms by their last change of wording in %s',(locale,title,date,length,sum)=>{
    localStorage.setItem('user-locale',locale);const {container}=render(<MemoryRouter><TermsOfUse/></MemoryRouter>);
    expect(screen.getByRole('heading',{level:1,name:title})).toBeInTheDocument();expect(container).toHaveTextContent(date);
    const words=container.textContent!.replace(date,'').replace(/\s+/g,'');
    expect([words.length,[...words].reduce((n,c,i)=>(n+c.codePointAt(0)!*(i%97+1))%1000003,0)],'The terms changed: update their date in both languages, then these two numbers.').toEqual([length,sum]);
  });
  // The policy said that registering needs a phone number and that the email is optional, long after the form had turned it round.
  it.each([['zh-TW','註冊需要顯示名稱、電子郵件和密碼；手機號碼和生日可以不填。'],['en-US','Registering needs a display name, an email address and a password; a phone number and birthday are optional.']])('names the same required and optional registration fields as the form in %s',(locale,sentence)=>{
    localStorage.setItem('user-locale',locale);
    const form=render(<MemoryRouter><AuthContext.Provider value={auth}><Register/></AuthContext.Provider></MemoryRouter>);
    const fields=[...form.container.querySelectorAll('input')];
    expect(fields.filter(field=>field.required).map(field=>field.id)).toEqual(['name','email','password','confirmation']);
    expect(fields.filter(field=>!field.required).map(field=>field.id)).toEqual(['phoneNumber','birthday']);
    form.unmount();
    render(<MemoryRouter><PrivacyPolicy/></MemoryRouter>);expect(document.body).toHaveTextContent(sentence);
  });
  it.each([['zh-TW',['代問時，我們會用 Wishlist 的帳號把您的問題轉給原賣家','不限次數，也不使用代問額度','從公開網站整理來的']],['en-US',['When you ask a seller through us, we pass your question on from a Wishlist account','without limit and without using your inquiry allowance','gathered from public websites']]] as const)('says what an ask sends out and where gathered items come from in %s',(locale,sentences)=>{
    localStorage.setItem('user-locale',locale);render(<MemoryRouter><PrivacyPolicy/></MemoryRouter>);
    for(const sentence of sentences)expect(document.body).toHaveTextContent(sentence);
    expect(document.body).not.toHaveTextContent('one inquiry each time');
  });
  // As for the terms above: this date had stayed at 2026-10-25 through four later changes.
  it.each([['zh-TW','隱私權政策','最後更新日期：2026-12-25',2405,753893],['en-US','Privacy Policy','Last updated: 2026-12-25',6795,46966]])('dates the privacy policy by its last change of wording in %s',(locale,title,date,length,sum)=>{
    localStorage.setItem('user-locale',locale);const {container}=render(<MemoryRouter><PrivacyPolicy/></MemoryRouter>);
    expect(screen.getByRole('heading',{level:1,name:title})).toBeInTheDocument();expect(container).toHaveTextContent(date);
    const words=container.textContent!.replace(date,'').replace(/\s+/g,'');
    expect([words.length,[...words].reduce((n,c,i)=>(n+c.codePointAt(0)!*(i%97+1))%1000003,0)],'The policy changed: update its date in both languages, then these two numbers.').toEqual([length,sum]);
  });
  it('describes current photo, location, chat, AI, and deletion processing in Chinese', () => {
    localStorage.setItem('user-locale', 'zh-TW');
    render(<MemoryRouter><PrivacyPolicy /></MemoryRouter>);
    expect(screen.getByText(/Flickr/)).toBeInTheDocument();
    expect(screen.getByText(/面交地點僅提供相關對話參與者/)).toBeInTheDocument();
    expect(screen.getByText(/照片與您提供的商品資訊可能交由 AI/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /刪除帳號/ })).toHaveAttribute('href', '/account-deletion');
    expect(screen.getByRole('link', { name: '支援頁面' })).toHaveAttribute('href', '/support');
    expect(screen.getByText(/不傳送網址查詢參數、驗證碼/)).toBeInTheDocument();
  });

  it.each(['zh-TW','en-US'])('explains private chat photos, truthful public counts and optional push identifiers in %s', locale => {
    localStorage.setItem('user-locale',locale);render(<MemoryRouter><PrivacyPolicy/></MemoryRouter>);
    const content=document.body.textContent!;
    expect(content).toContain('EXIF');expect(content).toContain('Expo');expect(content).toContain('APNs');expect(content).toContain('FCM');
    if(locale==='zh-TW') {expect(content).toContain('不公開名單');expect(content).toContain('訊息內容預覽預設關閉');expect(content).toContain('不會因補傳照片而自動送交 AI');}
    else {expect(content).toContain('never lists of people');expect(content).toContain('Message previews are off by default');expect(content).toContain('not automatically sent to AI');}
  });

  it('offers public feedback without requiring app sign-in', () => {
    localStorage.setItem('user-locale', 'en-US');
    render(<MemoryRouter><AuthContext.Provider value={auth}><SupportPage /></AuthContext.Provider></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Contact support' }));
    expect(screen.getByText('Email (Required for reply)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Delete account and data' })).toHaveAttribute('href', '/account-deletion');
  });
});

// Owner rule (Hank, 2026-12-03): Back returns to the page that opened the policy; opened directly or in a new tab
// (no earlier page of the site), it goes to the home page instead of doing nothing or leaving the site.
describe('policy Back returns to the previous step', () => {
  function Where() { const location = useLocation(), type = useNavigationType(); return <output aria-label="where">{location.pathname + ' ' + type}</output>; }
  const routed = (entries: string[]) => <MemoryRouter initialEntries={entries}><AuthContext.Provider value={auth}><Where /><Routes>
    <Route path="/" element={<p>首頁</p>} /><Route path="/support" element={<SupportPage />} /><Route path="/privacy" element={<PrivacyPolicy />} /><Route path="/terms" element={<TermsOfUse />} />
  </Routes></AuthContext.Provider></MemoryRouter>;
  it.each(['/privacy', '/terms'])('%s returns to the page that opened it', path => {
    localStorage.setItem('user-locale', 'en-US');
    render(routed(['/support', path]));
    fireEvent.click(screen.getByRole('button', { name: 'Go back' }));
    expect(screen.getByLabelText('where')).toHaveTextContent('/support POP');
  });
  it.each(['/privacy', '/terms'])('%s opened directly goes to the home page without adding an entry', path => {
    localStorage.setItem('user-locale', 'en-US');
    render(routed([path]));
    fireEvent.click(screen.getByRole('button', { name: 'Go back' }));
    expect(screen.getByLabelText('where')).toHaveTextContent('/ REPLACE');
    expect(screen.getByText('首頁')).toBeInTheDocument();
  });
});
