import {MemoryRouter} from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import SourceProductDetail from './SourceProductDetail';
import OriginalSourceLink from './OriginalSourceLink';
import { makeSourceLead } from '../__tests__/fixtures/sourceLead';
afterEach(() => localStorage.clear());
it('retains original source facts, pending-contact status and photo order', () => {
 localStorage.setItem('user-locale','zh-TW');const item=makeSourceLead();render(<MemoryRouter><SourceProductDetail item={item}/></MemoryRouter>);
 expect(screen.getByText(item.title)).toBeVisible();expect(screen.getByText(item.publicFacts!.priceText)).toBeVisible();expect(screen.getByText(item.publicFacts!.sourceAccessNotice)).toBeVisible();
 expect(screen.getByText(item.summary)).toBeVisible();expect(document.body).not.toHaveTextContent(/收訊路由|未外送|賣家的聯絡方式/);expect(screen.getAllByRole('img')[0]).toHaveAttribute('src',item.media![0].imageUrl);
 expect(screen.getByRole('link',{name:'到原網站看'})).toHaveAttribute('href',item.canonicalUrl);
});
it('shows the no-area and no-photo states without inventing a price or pickup point', () => {
 localStorage.setItem('user-locale','en-US');const item={...makeSourceLead(),locationPrecision:'CONTACT_FOR_LOCATION' as const,county:null,district:null,publicPlaceName:null,publicAddress:null,latitude:null,longitude:null,media:[],publicFacts:null};render(<MemoryRouter><SourceProductDetail item={item}/></MemoryRouter>);
 expect(screen.getByText('Ask about price')).toBeVisible();expect(screen.getByText(/Check the original post for the area/)).toBeVisible();expect(screen.getByText('No item image is available')).toBeVisible();expect(screen.queryByText('臺南市')).not.toBeInTheDocument();
});
it('labels a blacklisted source with red 疑似詐騙 linking to the scam record', () => {
 const caseUrl='https://eclawbot.com/scam-records/#case/11111111-2222-4333-8444-555555555555';
 localStorage.setItem('user-locale','zh-TW');render(<MemoryRouter><SourceProductDetail item={{...makeSourceLead(),scamCaseUrl:caseUrl}}/></MemoryRouter>);
 const scamLink=screen.getByRole('link',{name:'疑似詐騙警示，查看疑似詐騙紀錄'});
 expect(scamLink).toHaveAttribute('href',caseUrl);
 // Label and hint are separate segments (only the label is nowrap) so the hint can wrap.
 expect(scamLink).toHaveTextContent('疑似詐騙（點看疑似詐騙紀錄）');
 expect(screen.getByText('疑似詐騙')).toBeVisible();
 expect(screen.getByText('（點看疑似詐騙紀錄）')).toBeVisible();
});
it('does not label a lookalike domain as Facebook', () => {
 localStorage.setItem('user-locale','en-US');render(<OriginalSourceLink url="https://facebook.com.example.invalid/post"/>);expect(screen.getByRole('link',{name:'View on the original site'})).toHaveAttribute('href','https://facebook.com.example.invalid/post');expect(screen.queryByText(/Facebook/)).not.toBeInTheDocument();
});
it.each([
 ['https://shopee.tw/x-i.1.2','到蝦皮看原賣場','View listing on Shopee'],['https://www.facebook.com/groups/1/posts/2','到 Facebook 看原文','View post on Facebook'],
 ['https://www.threads.com/@a/post/b','到 Threads 看原文','View post on Threads'],['https://www.dcard.tw/f/buyonline/p/1','到 Dcard 看原文','View post on Dcard'],
 ['https://tw.carousell.com/p/x-1','到旋轉拍賣看原賣場','View listing on Carousell'],['https://www.ruten.com.tw/item/1/','到露天看原賣場','View listing on Ruten'],
])('names the platform a source link opens, without printing the address: %s',(url,zh,en)=>{
 for(const [locale,name] of [['zh-TW',zh],['en-US',en]]){localStorage.setItem('user-locale',locale);const view=render(<OriginalSourceLink url={url}/>);expect(screen.getByRole('link',{name})).toHaveAttribute('href',url);expect(view.container).not.toHaveTextContent('http');view.unmount();}
});
it.each([['zh-TW','這是從公開的 Facebook 社團貼文整理的，不是賣家自己刊登。有沒有貨，請以原貼文為準。'],['en-US','Compiled from a public Facebook group post, not listed here by the seller. Check the original post for availability.']])('says where the item comes from in the reader\'s language: %s',(locale,shown)=>{
 localStorage.setItem('user-locale',locale);const item=makeSourceLead();render(<MemoryRouter><SourceProductDetail item={{...item,publicFacts:{...item.publicFacts!,sourceAccessNotice:'這是從公開的 Facebook 社團貼文整理的，不是賣家自己刊登。有沒有貨，請以原貼文為準。'}}}/></MemoryRouter>);
 expect(screen.getByText(shown)).toBeVisible();
});
