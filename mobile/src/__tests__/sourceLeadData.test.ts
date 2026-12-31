import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { giftRoundText, parseGiftRound, parseLead, parseLeadPage, parseLeadRoom, sourceLeadCutoff } from '../sourceLeadData';
const id = '11111111-1111-4111-8111-111111111111';
const lead = () => ({ id, kind: 'SOURCE_LEAD', title: '來源線索：書籍', summary: '自撰事實摘要', canonicalUrl: 'https://www.facebook.com/groups/123/posts/456', county: '臺南市', district: '永康區', publicPlaceName: '公共地標', publicAddress: '臺南市永康區合成路123號', latitude: 23, longitude: 120.23, postedEarliestAt: new Date(Date.now() - 86400000).toISOString(), postedLatestAt: new Date(Date.now() - 86400000).toISOString(), checkedAt: new Date().toISOString(), stockStatus: 'UNKNOWN', qualifiedSupply: false, checkoutEnabled: false, notice: '待確認', publicFacts: null, coordinateSourceUrl: 'https://www.openstreetmap.org/node/2884639590', coordinateAttribution: { text: '© OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright', license: 'ODbL-1.0', licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/' } });
describe('source leads stay separate from stock and checkout', () => {
    it('accepts unknown stock without image, preserves OSM notice', () => { const r = parseLead(lead()); expect(r.stockStatus).toBe('UNKNOWN'); expect(r.checkoutEnabled).toBe(false); expect(r.coordinateAttribution?.license).toBe('ODbL-1.0'); });
    it('preserves server-selected source dates and rejects contradictory or future chronology', () => { expect(sourceLeadCutoff(Date.parse('2026-10-02T00:00:00Z'))).toBe(Date.parse('2026-08-01T16:00:00Z')); for (const patch of [{ postedEarliestAt: new Date().toISOString() }, { checkedAt: new Date(Date.now() + 3600000).toISOString() }])
        expect(() => parseLead({ ...lead(), ...patch })).toThrow(); });
    it('uses the server publication decision for older checked records rather than hiding them with a second client expiry',()=>{expect(parseLead({...lead(),checkedAt:new Date(Date.now()-49*3600000).toISOString()}).id).toBe(id);});
    it('rejects private/unsupported fields, unsafe URLs and bad coordinate licence', () => { for (const patch of [{ imageUrl: 'copied-image' }, { sellerRoute: 'private' }, { qualifiedSupply: true }, { canonicalUrl: 'https://user:secret@example.invalid/post' }, { coordinateAttribution: { ...lead().coordinateAttribution, url: 'https://wrong.invalid/license' } }])
        expect(() => parseLead({ ...lead(), ...patch })).toThrow(); });
    it('pagination preserves identity and rejects duplicates', () => { expect(parseLeadPage({ enabled: true, items: [lead()], nextCursor: null }).items).toHaveLength(1); expect(() => parseLeadPage({ enabled: true, items: [lead(), lead()], nextCursor: null })).toThrow(); });
    it('inquiry keeps cancel/review states, prohibits private audit payloads and checkout', () => { const room = { id, leadId: id, state: 'CANCEL_REQUESTED', available: false, events: [], transferHash: 'a'.repeat(64), routeVerified: false, delivered: false, delivery: null, checkoutEnabled: false, orderCreated: false, notice: '停止代轉' }; expect(parseLeadRoom(room, id).state).toBe('CANCEL_REQUESTED'); expect(() => parseLeadRoom({ ...room, buyerUserId: 3 }, id)).toThrow(); expect(() => parseLeadRoom({ ...room, orderCreated: true }, id)).toThrow(); });
});

it('accepts only stable item-bound media routes, rejects another item or source',()=>{const mediaId='22222222-2222-4222-8222-222222222222';const photo={id:mediaId,sourceUrl:lead().canonicalUrl,imageUrl:'https://wishlist.example.com/api/source-leads/'+id+'/media/'+mediaId+'/image',thumbnailUrl:'https://wishlist.example.com/api/source-leads/'+id+'/media/'+mediaId+'/thumbnail',alt:'原圖'};expect(parseLead({...lead(),media:[photo]}).media).toHaveLength(1);for(const patch of [{sourceUrl:'https://example.invalid/other'},{imageUrl:'https://scontent.example.com/temporary.jpg'},{thumbnailUrl:'https://wishlist.example.com/api/source-leads/other/media/'+mediaId+'/thumbnail'}])expect(()=>parseLead({...lead(),media:[{...photo,...patch}]})).toThrow();});

it('separates county illustration from public pickup; accepts explicit Taipei unknown district only',()=>{const b={...lead(),county:'臺北市',district:'行政區未明示',publicPlaceName:'臺北市概略示意位置',publicAddress:'臺北市（概略位置，非取貨點）',locationPrecision:'COUNTY_ILLUSTRATION',coordinateAttribution:null,coordinateSourceUrl:'https://data.gov.tw/dataset/25489'};expect(parseLead(b).district).toBe('行政區未明示');for(const patch of [{locationPrecision:'PRECISE'},{locationPrecision:undefined},{district:'亂填區'},{county:'新北市'},{publicAddress:'臺北市合成住家地址'},{qualifiedSupply:true},{checkoutEnabled:true},{coordinateAttribution:lead().coordinateAttribution}])expect(()=>parseLead({...b,...patch})).toThrow();});

 it('keeps verified Shopee observation separate from an unavailable publication date',()=>{
  const at=new Date(Date.now()-3600000).toISOString().replace(/\.\d{3}Z$/,'Z');const sample={...lead(),canonicalUrl:'https://shopee.tw/product/123/456',locationPrecision:'CONTACT_FOR_LOCATION',county:null,district:null,publicPlaceName:null,publicAddress:null,latitude:null,longitude:null,coordinateSourceUrl:null,coordinateAttribution:null,postedEarliestAt:null,postedLatestAt:null,dateBasis:'FIRST_OBSERVED',firstObservedAt:at,publicFacts:{priceText:'NT$ 55',priceUnitStatus:'unknown',currencyStatus:'TWD',sourceAccessNotice:'合成來源',originalDateLabel:'刊登日期未提供；首次查核 '+at,locationRelation:'地點待確認',coordinateQualityNotes:[]}};
  expect(parseLead(sample).postedLatestAt).toBeNull();expect(parseLead(sample).firstObservedAt).toBe(at);
  for(const patch of [{postedLatestAt:at},{dateBasis:undefined},{canonicalUrl:'https://example.com/product/123/456'},{firstObservedAt:new Date(Date.now()+86400000).toISOString()}])expect(()=>parseLead({...sample,...patch})).toThrow();
 });

describe('gift round in the source inquiry room', () => {
 const room = () => ({ id, leadId: id, state: 'DELIVERED', available: true, events: [], transferHash: 'a'.repeat(64), routeVerified: true, delivered: true, delivery: { at: new Date().toISOString(), channel: 'FACEBOOK_UI', verification: 'MANUAL_UI_RECEIPT' }, checkoutEnabled: false, orderCreated: false, notice: '只協助收件' });
 it('opens a room delivered as a Threads reply (relay=3), and still refuses an unknown channel', () => {
  for (const channel of ['THREADS_UI', 'DCARD_UI', 'FACEBOOK_UI']) expect(parseLeadRoom({ ...room(), delivery: { ...room().delivery, channel } }, id).state).toBe('DELIVERED');
  expect(() => parseLeadRoom({ ...room(), delivery: { ...room().delivery, channel: 'X_UI' } }, id)).toThrow();
 });
 it('shows the place in a gift round when the server sends one', () => {
  const parsed = parseLeadRoom({ ...room(), giftRound: { status: 'QUEUED', entrants: 3, drawnAt: null } }, id);
  expect(parsed.giftRound).toEqual({ status: 'QUEUED', entrants: 3, drawnAt: null }); expect(parsed.state).toBe('DELIVERED');
  expect(parseLeadRoom({ ...room(), giftRound: { status: 'WON', entrants: 4, drawnAt: '2026-11-30T09:00:00.000Z' } }, id).giftRound?.status).toBe('WON');
 });
 it('tolerates older servers without the field', () => {
  const parsed = parseLeadRoom(room(), id); expect(parsed.giftRound).toBeUndefined(); expect('giftRound' in parsed).toBe(false);
 });
 it('drops a malformed gift round without breaking the room', () => {
  for (const giftRound of [null, 'WON', [], { status: 'LOST', entrants: 1, drawnAt: null }, { status: 'WON', entrants: -1, drawnAt: null }, { status: 'WON', entrants: 1.5, drawnAt: null }, { status: 'WON', entrants: '3', drawnAt: null },
   { status: 'WON', entrants: 3, drawnAt: 'yesterday' }, { status: 'WON', entrants: 3 }, { status: 'WON', entrants: 3, drawnAt: null, winner: 7 }]) {
   const parsed = parseLeadRoom({ ...room(), giftRound }, id); expect(parsed.id).toBe(id); expect(parsed.giftRound).toBeUndefined(); expect(parseGiftRound(giftRound)).toBeNull();
  }
  expect(() => parseLeadRoom({ ...room(), giftRound: { status: 'WON', entrants: 1, drawnAt: null }, buyerUserId: 3 }, id)).toThrow();
 });
 it('says each status in plain words, with the count only when the server gave one', () => {
  expect(giftRoundText({ status: 'QUEUED', entrants: null, drawnAt: null })).toBe('已排隊，贈送者答應給之後會抽籤');
  expect(giftRoundText({ status: 'QUEUED', entrants: 3, drawnAt: null })).toBe('已排隊，贈送者答應給之後會抽籤（共 3 人）');
  expect(giftRoundText({ status: 'WON', entrants: 3, drawnAt: '2026-11-30T09:00:00.000Z' })).toBe('你抽中了！請看贈送者的回覆，盡快聯絡取件');
  expect(giftRoundText({ status: 'NOT_DRAWN', entrants: 5, drawnAt: '2026-11-30T09:00:00.000Z' })).toBe('這次沒抽中（共 5 人排隊）');
  // Gift asks never use 代問額度, so nothing is refunded and the line does not say so.
  expect(giftRoundText({ status: 'QUEUED_AFTER_DRAW', entrants: null, drawnAt: null })).toBe('已有人排隊，這次沒有幫你代問');
  expect(giftRoundText({ status: 'QUEUED_AFTER_DRAW', entrants: 4, drawnAt: '2026-11-30T09:00:00.000Z' })).not.toMatch(/額度|退回/);
 });
 it('asks for the gift round on every room read, receipts included (gift=1 is opt-in)', () => {
  const source = readFileSync(new URL('../useNativeSourceInquiry.ts', import.meta.url), 'utf8');
  expect(source.match(/relay=3&gift=1`/g)).toHaveLength(3); expect(source).not.toMatch(/relay=2/);
 });
});

it('keeps a validated scam case link on a lead and rejects other destinations',()=>{
 const scamCaseUrl='https://eclawbot.com/scam-records/#case/11111111-2222-4333-8444-555555555555';
 expect(parseLead({...lead(),scamCaseUrl}).scamCaseUrl).toBe(scamCaseUrl);
 expect(parseLead({...lead(),scamCaseUrl:null}).scamCaseUrl).toBeNull();
 for(const url of ['http://eclawbot.com/scam-records/','https://evil.example/scam-records/','javascript:alert(1)'])
  expect(()=>parseLead({...lead(),scamCaseUrl:url})).toThrow();
});

it('tolerates a phone clock up to five minutes behind the server, page included', () => {
 const ahead = (ms: number) => new Date(Date.now() + ms).toISOString();
 for (const ms of [17_000, 299_000]) {
  expect(parseLead({ ...lead(), postedLatestAt: ahead(ms), checkedAt: ahead(ms) }).id).toBe(id);
  expect(parseLeadPage({ enabled: true, items: [lead(), { ...lead(), id: '22222222-2222-4222-8222-222222222222', checkedAt: ahead(ms) }], nextCursor: null }).items).toHaveLength(2);
 }
 for (const patch of [{ checkedAt: ahead(301_000) }, { postedLatestAt: ahead(301_000) }, { checkedAt: 'not-a-date' }, { postedEarliestAt: ahead(60_000), postedLatestAt: ahead(0) }])
  expect(() => parseLead({ ...lead(), ...patch })).toThrow('線索日期失效');
});
