import { uuid } from './listingForm';
import { TAIWAN_DISTRICTS } from './taiwanAdministrativeDistricts';
import { validatedScamCaseUrl } from './scamCase';
import { taiwanDay } from '../shared/taiwanFormat';
export type LeadPhoto = { id: string; sourceUrl: string; imageUrl: string; thumbnailUrl: string; alt: string };
export type ContactRouting={status:'VERIFIED'|'UNAVAILABLE'|'UNVERIFIED';reason:string;checkedAt:string|null};
export function parseContactRouting(value:unknown):ContactRouting {
 const c=obj(value);if(Object.keys(c).some(k=>!['status','reason','checkedAt'].includes(k))||!['VERIFIED','UNAVAILABLE','UNVERIFIED'].includes(c.status)||typeof c.reason!=='string'||!c.reason.trim()||c.reason.length>240||!(c.checkedAt===null||typeof c.checkedAt==='string'&&Number.isFinite(Date.parse(c.checkedAt))))throw new Error('來源聯絡狀態錯誤');return c as ContactRouting;
}
export type PhotoCompleteness={status:'UNVERIFIED'|'INCOMPLETE'|'IMPORTED_COMPLETE'|'STALE'|'OVER_LIMIT';sourceCount:number|null;physicalSourceCount:number|null;importedCount:number;limit:number};
export type SourceLead = {
    photoCompleteness?:PhotoCompleteness;
    locationPrecision?:'COUNTY_ILLUSTRATION'|'CONTACT_FOR_LOCATION';
    contactRouting?:ContactRouting;
    media?: LeadPhoto[];
    id: string;
    kind: 'SOURCE_LEAD';
    title: string;
    summary: string;
    canonicalUrl: string;
    scamCaseUrl?: string | null;
    // All null only for CONTACT_FOR_LOCATION: no region, never on the map.
    county: string | null;
    district: string | null;
    publicPlaceName: string | null;
    publicAddress: string | null;
    latitude: number | null;
    longitude: number | null;
    postedEarliestAt: string | null;
    postedLatestAt: string | null;
    dateBasis?: 'FIRST_OBSERVED';
    firstObservedAt?: string;
    checkedAt: string;
    stockStatus: 'UNKNOWN';
    qualifiedSupply: false;
    checkoutEnabled: false;
    notice: string;
    publicFacts: {
        priceText: string;
        priceUnitStatus: string;
        currencyStatus: string;
        sourceAccessNotice: string;
        originalDateLabel: string;
        locationRelation: string;
        coordinateQualityNotes: string[];
    } | null;
    coordinateSourceUrl: string | null;
    coordinateAttribution: {
        text: string;
        url: string;
        license: string;
        licenseUrl: string;
    } | null;
};
// A phone clock can lag the server; freshly checked leads stay open within this skew (same 5 minutes as external listings).
export const SOURCE_LEAD_CLOCK_SKEW_MS = 5 * 60_000;
const obj = (v: unknown): Record<string, any> => { if (!v || typeof v !== 'object' || Array.isArray(v))
    throw new Error('線索格式錯誤'); return v as Record<string, any>; };
export function sourceLeadCutoff(now = Date.now()) { const [y, m, d] = taiwanDay(now); const first = new Date(Date.UTC(y, m - 3, 1)), end = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate(); return Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d, end)) - 8 * 3600000; }
export function parseLead(v: unknown): SourceLead { const r = obj(v); const contact = r.locationPrecision === 'CONTACT_FOR_LOCATION'; const keys = ['id', 'kind', 'title', 'summary', 'canonicalUrl', 'county', 'district', 'publicPlaceName', 'publicAddress', 'latitude', 'longitude', 'postedEarliestAt', 'postedLatestAt', 'checkedAt', 'stockStatus', 'qualifiedSupply', 'checkoutEnabled', 'notice', 'publicFacts', 'coordinateSourceUrl', 'coordinateAttribution', 'media','scamCaseUrl','photoCompleteness','contactRouting','locationPrecision','dateBasis','firstObservedAt']; if (Object.keys(r).some(k => !keys.includes(k)) || !uuid(r.id) || r.kind !== 'SOURCE_LEAD' || r.stockStatus !== 'UNKNOWN' || r.qualifiedSupply !== false || r.checkoutEnabled !== false || (contact?['county','district','publicPlaceName','publicAddress','latitude','longitude','coordinateSourceUrl','coordinateAttribution'].some(k=>r[k]!==null):(!TAIWAN_DISTRICTS[r.county]?.has(r.district)&&!(r.locationPrecision==='COUNTY_ILLUSTRATION'&&!!TAIWAN_DISTRICTS[r.county]&&r.district==='行政區未明示')) || ['publicPlaceName', 'publicAddress'].some(k => typeof r[k] !== 'string' || !r[k].trim()) || typeof r.latitude !== 'number' || r.latitude < 20 || r.latitude > 26.6 || typeof r.longitude !== 'number' || r.longitude < 117 || r.longitude > 123.8 || !Number.isFinite(r.latitude) || !Number.isFinite(r.longitude)) || ['title', 'summary', 'notice'].some(k => typeof r[k] !== 'string' || !r[k].trim()) || r.title.length > 100 || r.summary.length > 240)
    throw new Error('線索格式錯誤'); if(r.locationPrecision!==undefined&&!contact&&(r.locationPrecision!=='COUNTY_ILLUSTRATION'||r.publicPlaceName!==r.county+'概略示意位置'||r.publicAddress!==r.county+'（概略位置，非取貨點）'||r.coordinateAttribution!==null))throw new Error('概略位置格式錯誤'); validatedScamCaseUrl(r.scamCaseUrl); const u = new URL(r.canonicalUrl); if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hash || u.search)
    throw new Error('來源連結錯誤'); if (r.publicFacts !== null) {
    const f = obj(r.publicFacts);
    if (Object.keys(f).some(k => !['priceText', 'priceUnitStatus', 'currencyStatus', 'sourceAccessNotice', 'originalDateLabel', 'locationRelation', 'coordinateQualityNotes'].includes(k)) || ['priceText', 'priceUnitStatus', 'currencyStatus', 'sourceAccessNotice', 'originalDateLabel', 'locationRelation'].some(k => typeof f[k] !== 'string' || !f[k] || f[k].length > 300) || !Array.isArray(f.coordinateQualityNotes) || f.coordinateQualityNotes.some((v: unknown) => typeof v !== 'string' || v.length > 500))
        throw new Error('公開事實格式錯誤');
} const cu = contact ? null : new URL(r.coordinateSourceUrl); if (cu && (cu.protocol !== 'https:' || cu.username || cu.password || cu.search || cu.hash))
    throw new Error('座標來源錯誤'); if (r.coordinateAttribution !== null) {
    const a = obj(r.coordinateAttribution);
    if (a.text !== '© OpenStreetMap contributors' || a.url !== 'https://www.openstreetmap.org/copyright' || a.license !== 'ODbL-1.0' || a.licenseUrl !== 'https://opendatacommons.org/licenses/odbl/1-0/')
        throw new Error('座標署名錯誤');
} if (r.media !== undefined) {
 if (!Array.isArray(r.media) || r.media.length > 32 || new Set(r.media.map((m:any)=>m.id)).size !== r.media.length) throw new Error('來源圖片映射錯誤');
 for (const m of r.media) {
  if (!m || Object.keys(m).some(k=>!['id','sourceUrl','imageUrl','thumbnailUrl','alt'].includes(k)) || !uuid(m.id) || m.sourceUrl !== r.canonicalUrl || typeof m.alt !== 'string' || !m.alt.trim() || m.alt.length > 100) throw new Error('來源圖片映射錯誤');
  const image = new URL(m.imageUrl), thumbnail = new URL(m.thumbnailUrl);
  if (image.protocol !== 'https:' || image.username || image.password || image.port || image.search || image.hash || thumbnail.origin !== image.origin || thumbnail.search || thumbnail.hash || thumbnail.username || thumbnail.password || image.pathname !== '/api/source-leads/'+r.id+'/media/'+m.id+'/image' || thumbnail.pathname !== '/api/source-leads/'+r.id+'/media/'+m.id+'/thumbnail') throw new Error('來源圖片路由錯誤');
 }
} if(r.photoCompleteness!==undefined){const c=obj(r.photoCompleteness);if(Object.keys(c).some(k=>!['status','sourceCount','physicalSourceCount','importedCount','limit'].includes(k))||!['UNVERIFIED','INCOMPLETE','IMPORTED_COMPLETE','STALE','OVER_LIMIT'].includes(c.status)||c.limit!==32||!(c.sourceCount===null||Number.isSafeInteger(c.sourceCount)&&c.sourceCount>=0&&c.sourceCount<=500)||!(c.physicalSourceCount===null||Number.isSafeInteger(c.physicalSourceCount)&&c.physicalSourceCount>=0&&c.sourceCount!==null&&c.physicalSourceCount<=c.sourceCount)||!Number.isSafeInteger(c.importedCount)||c.importedCount!==(r.media??[]).length||(c.status==='IMPORTED_COMPLETE'&&(c.sourceCount===0||c.sourceCount!==c.importedCount))||(c.status==='OVER_LIMIT'&&!(c.sourceCount>c.limit)))throw new Error('來源圖片完整性格式錯誤');} if(r.contactRouting!==undefined)parseContactRouting(r.contactRouting); const observed = r.dateBasis === 'FIRST_OBSERVED';
 if (r.dateBasis !== undefined || r.firstObservedAt !== undefined) {
  if (!observed || !contact || u.hostname !== 'shopee.tw' || !(/^\/product\/[1-9][0-9]*\/[1-9][0-9]*$/.test(u.pathname) || /^\/[^/]+-i\.[1-9][0-9]*\.[1-9][0-9]*$/.test(u.pathname)) || r.postedEarliestAt !== null || r.postedLatestAt !== null || typeof r.firstObservedAt !== 'string' || !Number.isFinite(Date.parse(r.firstObservedAt)) || Date.parse(r.firstObservedAt) > Date.parse(r.checkedAt) || r.publicFacts?.originalDateLabel !== '刊登日期未提供；首次查核 ' + r.firstObservedAt) throw new Error('來源查核日期格式錯誤');
 }
 const times = [observed ? r.firstObservedAt : r.postedEarliestAt, observed ? r.firstObservedAt : r.postedLatestAt, r.checkedAt].map(Date.parse); if (times.some(v => !Number.isFinite(v)) || times[0] > times[1] || times[1] > Date.now() + SOURCE_LEAD_CLOCK_SKEW_MS || times[2] > Date.now() + SOURCE_LEAD_CLOCK_SKEW_MS)
    throw new Error('線索日期失效'); return r as SourceLead; }
export function parseLeadPage(v: unknown) { const r = obj(v); if (typeof r.enabled !== 'boolean' || !Array.isArray(r.items) || r.items.length > 25 || !(r.nextCursor === null || uuid(r.nextCursor)) || (!r.enabled && (r.items.length || r.nextCursor !== null)))
    throw new Error('線索分頁錯誤'); const items = r.items.map(parseLead); if (new Set(items.map((r: SourceLead) => r.id)).size !== items.length)
    throw new Error('線索重複'); return { items: items as SourceLead[], nextCursor: r.nextCursor as string | null, enabled: r.enabled as boolean }; }
// A gift asked once for everyone (server giftRound.ts); only sent when the room is read with gift=1.
export type GiftRound = { status: 'QUEUED' | 'WON' | 'NOT_DRAWN' | 'QUEUED_AFTER_DRAW'; entrants: number | null; drawnAt: string | null };
/** The room's place in a gift round, or null when absent (older servers) or malformed: the room still shows. */
export function parseGiftRound(value: unknown): GiftRound | null {
 if (!value || typeof value !== 'object' || Array.isArray(value)) return null; const g = value as Record<string, unknown>;
 if (Object.keys(g).sort().join(',') !== 'drawnAt,entrants,status' || !['QUEUED', 'WON', 'NOT_DRAWN', 'QUEUED_AFTER_DRAW'].includes(g.status as string)
  || !(g.entrants === null || typeof g.entrants === 'number' && Number.isSafeInteger(g.entrants) && g.entrants >= 0 && g.entrants <= 100000)
  || !(g.drawnAt === null || typeof g.drawnAt === 'string' && g.drawnAt.length <= 64 && Number.isFinite(Date.parse(g.drawnAt)))) return null;
 return { status: g.status as GiftRound['status'], entrants: g.entrants as number | null, drawnAt: g.drawnAt as string | null };
}
/** The short status line at the top of the room. */
export function giftRoundText(round: GiftRound) {
 return round.status === 'QUEUED' ? '已排隊，贈送者答應給之後會抽籤' + (round.entrants ? `（共 ${round.entrants} 人）` : '')
  : round.status === 'WON' ? '你抽中了！請看贈送者的回覆，盡快聯絡取件'
  : round.status === 'NOT_DRAWN' ? '這次沒抽中' + (round.entrants ? `（共 ${round.entrants} 人排隊）` : '')
  : '已有人排隊，這次沒有幫你代問';
}
export type LeadRoom = {
    giftRound?: GiftRound;
    transferIssue?: { code: 'FACEBOOK_COMMENT_REJECTED'; checkedAt: string; originalPostUrl: string };
    id: string;
    leadId: string;
    state: string;
    available: boolean;
    events: {
        requestId: string;
        action: string;
        text?: string;
        at: string;
        reservationId?:string;
    }[];
    transferHash: string;
    routeVerified: boolean;
    delivered: boolean;
    delivery: {
        at: string;
        channel: string;
        verification: string;
    } | null;
    checkoutEnabled: false;
    orderCreated: false;
    notice: string;
};
export function parseLeadRoom(v: unknown, leadId: string): LeadRoom { const r = obj(v); if (Object.keys(r).some(k => !['id', 'leadId', 'state', 'available', 'events', 'transferHash', 'routeVerified', 'delivered', 'delivery', 'transferIssue', 'giftRound', 'checkoutEnabled', 'orderCreated', 'notice'].includes(k)) || !uuid(r.id) || r.leadId !== leadId || !['INQUIRY', 'WAITING_ROUTE', 'TRANSFER_RESERVED', 'CANCEL_REQUESTED', 'CANCELLED', 'DELIVERED', 'DELIVERY_REQUIRES_REVIEW'].includes(r.state) || typeof r.available !== 'boolean' || typeof r.routeVerified !== 'boolean' || typeof r.delivered !== 'boolean' || r.checkoutEnabled !== false || r.orderCreated !== false || !/^[a-f0-9]{64}$/.test(r.transferHash) || !Array.isArray(r.events) || r.events.length > 201 || r.events.length===201&&r.events[200]?.action!=='CANCEL' || r.events.some((e: any) => e.reservationId!==undefined&&!uuid(e.reservationId) || !uuid(e.requestId) || !['ASK', 'CONSENT', 'CANCEL', 'SELLER_REPLY', 'REVISE', 'REOPEN'].includes(e.action) || !Number.isFinite(Date.parse(e.at)) || (e.text !== undefined && (typeof e.text !== 'string' || e.text.length > 1500))))
    throw new Error('線索收件錯誤'); if (r.delivery !== null) {
    const d = obj(r.delivery);
    if (Object.keys(d).some(k => !['at', 'channel', 'verification'].includes(k)) || !Number.isFinite(Date.parse(d.at)) || !['FACEBOOK_UI', 'ECLAW', 'EMAIL', 'RUTEN_UI', 'DCARD_UI', 'CAROUSELL_UI', 'SHOPEE_UI', 'THREADS_UI'].includes(d.channel) || d.verification !== 'MANUAL_UI_RECEIPT')
        throw new Error('回執格式錯誤');
} if (r.transferIssue !== undefined) {
    const issue = obj(r.transferIssue); let safe = false;
    try { const url = new URL(issue.originalPostUrl); safe = url.protocol === 'https:' && url.hostname === 'www.facebook.com' && !url.username && !url.password && !url.port && !url.search && !url.hash && /^\/groups\/\d+\/posts\/\d+\/?$/.test(url.pathname); } catch { /* Invalid original source stays unreadable. */ }
    if (Object.keys(issue).some(k => !['code', 'checkedAt', 'originalPostUrl'].includes(k)) || issue.code !== 'FACEBOOK_COMMENT_REJECTED' || !Number.isFinite(Date.parse(issue.checkedAt)) || !safe || r.state !== 'DELIVERY_REQUIRES_REVIEW' || r.delivered || r.delivery !== null) throw new Error('代問未送達紀錄錯誤');
} const { giftRound, ...room } = r, round = giftRound === undefined ? null : parseGiftRound(giftRound);
 return (round ? { ...room, giftRound: round } : room) as LeadRoom; }

// 「沒寫地區」 is said only of a post somebody read for it; the server leaves 「看過原貼文」 in that description and in no other.
export const sourceLocationLabel=(lead:Pick<SourceLead,'locationPrecision'>&{summary?:string})=>lead.locationPrecision==='COUNTY_ILLUSTRATION'?'概略位置，非取貨點':lead.locationPrecision==='CONTACT_FOR_LOCATION'?lead.summary?.includes('看過原貼文，賣家沒寫地區')?'賣家沒寫地區，能不能寄送、在哪面交請先問賣家':'地區請看原貼文，能不能寄送、在哪面交請先問賣家':'公共面交點';
export type LocatedSourceLead = SourceLead & { county: string; district: string; publicPlaceName: string; publicAddress: string; latitude: number; longitude: number; coordinateSourceUrl: string };
export const isLocatedLead = (lead: SourceLead): lead is LocatedSourceLead => lead.locationPrecision !== 'CONTACT_FOR_LOCATION';
