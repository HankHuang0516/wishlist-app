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
 expect(screen.getByText(item.summary)).toBeVisible();expect(screen.getByText(/尚未核實原賣家/)).toBeVisible();expect(screen.getAllByRole('img')[0]).toHaveAttribute('src',item.media![0].imageUrl);
 expect(screen.getByRole('link',{name:'原始來源'})).toHaveAttribute('href',item.canonicalUrl);
});
it('shows the no-area and no-photo states without inventing a price or pickup point', () => {
 localStorage.setItem('user-locale','en-US');const item={...makeSourceLead(),locationPrecision:'CONTACT_FOR_LOCATION' as const,county:null,district:null,publicPlaceName:null,publicAddress:null,latitude:null,longitude:null,media:[],publicFacts:null};render(<MemoryRouter><SourceProductDetail item={item}/></MemoryRouter>);
 expect(screen.getByText('Ask about price')).toBeVisible();expect(screen.getByText(/No area provided/)).toBeVisible();expect(screen.getByText('No item image is available')).toBeVisible();expect(screen.queryByText('臺南市')).not.toBeInTheDocument();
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
 localStorage.setItem('user-locale','en-US');render(<OriginalSourceLink url="https://facebook.com.example.invalid/post"/>);expect(screen.getByRole('link',{name:'Original source'})).toHaveAttribute('href','https://facebook.com.example.invalid/post');expect(screen.queryByText('View original Facebook post')).not.toBeInTheDocument();
});
