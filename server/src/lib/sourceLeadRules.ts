import { SOURCE_VALIDITY_MS } from './sourceValidity';
import { observedShopeeListing } from './sourceObservedListing';
import {parsePhotoInventory, photoCompleteness} from './sourcePhotoInventory';
import {countyIllustration, isCountyIllustration, COUNTY_ILLUSTRATION_SOURCE, COUNTY_ILLUSTRATION_LABEL, UNKNOWN_SOURCE_DISTRICT} from './sourceCountyIllustration';
import {isContactLocation, CONTACT_LOCATION_NOTICE} from './sourceContactLocation';
import {publicCommentRoute} from './sourcePublicComment';
import {platformRoute, PLATFORM_CHANNELS} from './sourcePlatformRelay';
import { sourceLeadMediaDTO } from './sourceLeadMedia';
import type { ExternalSourceLead } from '@prisma/client';
import { archiveGate } from './sourceLeadDateGate';
import { TAIWAN_DISTRICTS } from './taiwanAdministrativeDistricts';
import { forbiddenListingField, privateContactField } from './listingPolicy';
import { LeadError, digest, ref, publicUrl } from './sourceLeadPrimitives';
import { scamCaseUrlFor } from './scamBlacklist';
import { shownFacts, shownSummary } from './noAreaCopy';
export { LeadError, digest, ref, publicUrl } from './sourceLeadPrimitives';
export const object = (v: unknown): Record<string, any> => { if (!v || typeof v !== 'object' || Array.isArray(v))
    throw new LeadError('INVALID_OBJECT'); return v as Record<string, any>; };
export function exact(v: Record<string, any>, keys: string[]) { if (Object.keys(v).some(k => !keys.includes(k)))
    throw new LeadError('UNEXPECTED_FIELD'); }
const text = (v: unknown, max: number): v is string => typeof v === 'string' && !!v.trim() && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);
export function date(v: unknown) { if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(v) || !Number.isFinite(Date.parse(v)))
    throw new LeadError('ORIGINAL_DATE_REQUIRED'); return new Date(v); }
// Photos, re-check references and review refs change without the offer changing (Hank 2026-10-22):
// buyer consent, seller routes and leadCurrent stay bound to the substance only.
export function leadSubstance(e: any) { const { media, photoInventory, sourceCheckRef, reviewRef, ...rest } = e ?? {}; return rest; }
export function parseLead(input: unknown, now = new Date(), databaseMaster = false) {
    const b = object(input);
    exact(b, ['archiveItemId', 'libraryFileId', 'archiveVersion', 'archiveSha256', 'title', 'summary', 'canonicalUrl', 'county', 'district', 'publicPlaceName', 'publicAddress', 'latitude', 'longitude', 'postedEarliestAt', 'postedLatestAt', 'checkedAt', 'evidence']);
    const e = object(b.evidence);
    exact(e, ['sourceUrl', 'sourcePublic', 'publicSourceRef', 'dateRef', 'locationRef', 'coordinateRef', 'locationSourceUrl', 'coordinateSourceUrl', 'publicPlace', 'locationType', 'sourceMeetingPointConfirmed', 'independentlyReviewed', 'selfWrittenSummary', 'noCopiedTextOrImages', 'noPrivateData', 'reviewRef', 'publicFacts', 'coordinateNodeVersion', 'media', 'photoInventory', 'countyIllustration', 'sourceCheckRef', 'observedListing']);
    if (!text(b.archiveItemId, 160) || (!databaseMaster && (!/^libfile_[a-f0-9]{32}$/.test(b.libraryFileId) || !Number.isSafeInteger(b.archiveVersion) || b.archiveVersion < 0 || !/^[a-f0-9]{64}$/.test(b.archiveSha256))))
        throw new LeadError('ARCHIVE_IDENTITY_REQUIRED');
    if(databaseMaster && !ref(e.sourceCheckRef))throw new LeadError('BOUND_SOURCE_CHECK_REQUIRED');
    const canonicalUrl = publicUrl(b.canonicalUrl);
    if (!text(b.title, 100) || !text(b.summary, 240) || forbiddenListingField({ title: b.title, description: b.summary }) || privateContactField({ title: b.title, description: b.summary }) || /https?:\/\/|@|(?:電話|手機|LINE|微信|帳號)\s*[:：]/i.test(b.title + ' ' + b.summary))
        throw new LeadError('SAFE_SELF_WRITTEN_FACTS_REQUIRED');
    const approximate=isCountyIllustration(e),contact=isContactLocation(e);
    if(contact&&(!databaseMaster||[b.county,b.district,b.publicPlaceName,b.publicAddress,b.latitude,b.longitude].some(v=>v!==null)||e.publicPlace!==false||e.sourceMeetingPointConfirmed!==false||e.countyIllustration!==undefined||e.coordinateNodeVersion!==undefined||e.locationSourceUrl!==undefined||e.coordinateSourceUrl!==undefined))
        throw new LeadError('BOUND_CONTACT_LOCATION_REQUIRED');
    if (!approximate && !contact && (!TAIWAN_DISTRICTS[b.county]?.has(b.district) || !text(b.publicPlaceName, 100) || !text(b.publicAddress, 200) || !b.publicAddress.replace(/^台/, '臺').startsWith(b.county + b.district) || b.publicAddress.slice((b.county + b.district).length).trim().length < 3))
        throw new LeadError('CONCRETE_PUBLIC_PLACE_REQUIRED');
    if ([b.publicPlaceName, b.publicAddress].some(v => privateContactField({ title: v }) || forbiddenListingField({ title: v })))
        throw new LeadError('SAFE_PUBLIC_PLACE_REQUIRED');
    const firstObservedAt = observedShopeeListing(b, now, b.archiveItemId);
    if (firstObservedAt && (!databaseMaster || !contact)) throw new LeadError('BOUND_SHOPEE_OBSERVATION_REQUIRED');
    const postedEarliestAt = firstObservedAt ? null : date(b.postedEarliestAt), postedLatestAt = firstObservedAt ? null : date(b.postedLatestAt), checkedAt = date(b.checkedAt);
    if(approximate) {
        const c=object(e.countyIllustration),point=countyIllustration(b.county);
        exact(c,['county','sourceUrl','sourceCountyRef','representativeKey','approvalRef','districtStatus']);
        const districtUnknown=b.district===UNKNOWN_SOURCE_DISTRICT;
        if(!point||(!TAIWAN_DISTRICTS[b.county]?.has(b.district)&&!districtUnknown)||(districtUnknown?c.districtStatus!=='UNKNOWN':c.districtStatus!==undefined)||c.county!==b.county||c.sourceUrl!==canonicalUrl||!ref(c.sourceCountyRef)||!ref(c.approvalRef)||c.representativeKey!==point.key||b.latitude!==point.latitude||b.longitude!==point.longitude||b.publicPlaceName!==b.county+'概略示意位置'||b.publicAddress!==b.county+'（'+COUNTY_ILLUSTRATION_LABEL+'）'||e.publicPlace!==false||e.sourceMeetingPointConfirmed!==false||e.locationSourceUrl!==canonicalUrl||e.coordinateSourceUrl!==COUNTY_ILLUSTRATION_SOURCE||e.coordinateNodeVersion!==undefined)
            throw new LeadError('BOUND_COUNTY_ILLUSTRATION_REQUIRED');
    } else if(e.countyIllustration!==undefined) throw new LeadError('INVALID_LOCATION_PRECISION');
    if (e.sourceUrl !== canonicalUrl || [e.sourcePublic, e.independentlyReviewed, e.selfWrittenSummary, e.noCopiedTextOrImages, e.noPrivateData].some(v => v !== true) || (!approximate&&!contact&&([e.publicPlace,e.sourceMeetingPointConfirmed].some(v=>v!==true)||e.locationType!=='PUBLIC_MEETING_POINT')) || ![e.publicSourceRef, e.dateRef, ...(contact?[]:[e.locationRef, e.coordinateRef]), e.reviewRef].every(ref))
        throw new LeadError('BOUND_PUBLIC_EVIDENCE_REQUIRED');
    if(!contact){publicUrl(e.locationSourceUrl);publicUrl(e.coordinateSourceUrl);}
    if (e.publicFacts !== undefined) {
        const f = object(e.publicFacts);
        exact(f, ['priceText', 'priceUnitStatus', 'currencyStatus', 'sourceAccessNotice', 'originalDateLabel', 'locationRelation', 'coordinateQualityNotes']);
        if (['priceText', 'priceUnitStatus', 'currencyStatus', 'sourceAccessNotice', 'originalDateLabel', 'locationRelation'].some(k => !text(f[k], 300)) || !Array.isArray(f.coordinateQualityNotes) || f.coordinateQualityNotes.length > 5 || f.coordinateQualityNotes.some((v: any) => !text(v, 500)) || [...Object.values(f).filter(v => typeof v === 'string'), ...f.coordinateQualityNotes].some(v => privateContactField({ title: String(v) }) || forbiddenListingField({ title: String(v) })))
            throw new LeadError('SAFE_PUBLIC_FACTS_REQUIRED');
    }
    if (e.coordinateNodeVersion !== undefined && (!Number.isSafeInteger(e.coordinateNodeVersion) || e.coordinateNodeVersion < 1 || !/^https:\/\/www\.openstreetmap\.org\/node\/\d+$/.test(e.coordinateSourceUrl)))
        throw new LeadError('OSM_PROVENANCE_REQUIRED');
    if (!archiveGate({ originalPostedAt: null, originalPostedEarliestAt: postedEarliestAt ?? firstObservedAt, originalPostedLatestAt: postedLatestAt ?? firstObservedAt, ...(contact?{verifiedAddress:'seller-contact-required',addressEvidenceRef:'seller-contact-required',verifiedLatitude:23,verifiedLongitude:120}:{verifiedAddress: b.publicAddress, addressEvidenceRef: e.locationRef, verifiedLatitude: b.latitude, verifiedLongitude: b.longitude}) }, now, !databaseMaster) || checkedAt > now || (!databaseMaster && now.getTime() - checkedAt.getTime() > SOURCE_VALIDITY_MS))
        throw new LeadError('SOURCE_DATE_OR_LOCATION_EXPIRED');
    if(e.photoInventory !== undefined) { try {parsePhotoInventory(e.photoInventory,{archiveItemId:b.archiveItemId,canonicalUrl},now.getTime());} catch {throw new LeadError('INVALID_PHOTO_INVENTORY');} }
    const facts = { title: b.title, summary: b.summary, canonicalUrl, county: b.county, district: b.district, publicPlaceName: b.publicPlaceName, publicAddress: b.publicAddress, latitude: b.latitude, longitude: b.longitude, postedEarliestAt, postedLatestAt };
    return { ...facts, archiveItemId: b.archiveItemId, libraryFileId: b.libraryFileId, archiveVersion: b.archiveVersion, archiveSha256: b.archiveSha256, checkedAt, evidence: e, contentHash: digest({ facts, e: leadSubstance(e) }) };
}
export function leadCurrent(row: ExternalSourceLead, now = new Date()) {
    if (row.status !== 'PUBLISHED'||row.recordOrigin==='DB_MASTER'&&row.sourceClaimState!=='UNKNOWN')
        return false;
    try {
        const parsed = parseLead({ ...Object.fromEntries(['archiveItemId', 'libraryFileId', 'archiveVersion', 'archiveSha256', 'title', 'summary', 'canonicalUrl', 'county', 'district', 'publicPlaceName', 'publicAddress', 'latitude', 'longitude', 'evidence'].map(k => [k, (row as any)[k]])), postedEarliestAt: row.postedEarliestAt?.toISOString()??null, postedLatestAt: row.postedLatestAt?.toISOString()??null, checkedAt: row.checkedAt?.toISOString()??null }, now, row.recordOrigin==='DB_MASTER');
        return parsed.contentHash === row.contentHash;
    }
    catch {
        return false;
    }
}
export function contactRoutingDTO(lead:ExternalSourceLead,now=new Date()) {
    if(routeCurrent(lead,now))return {status:'VERIFIED',reason:'賣家的聯絡方式已確認，每次轉達前還會再確認一次。',checkedAt:object(lead.sellerRoute).verifiedAt};
    const r=lead.sellerRoute&&object(lead.sellerRoute);
    if(r&&['UNAVAILABLE','UNVERIFIED'].includes(r.status)&&r.leadId===lead.id&&r.sourceUrl===lead.canonicalUrl&&r.contentHash===lead.contentHash&&ref(r.identityEvidenceRef)&&ref(r.routeEvidenceRef)&&typeof r.reason==='string'&&r.reason.length<=240&&!privateContactField({title:r.reason})&&Number.isFinite(Date.parse(r.checkedAt))&&Date.parse(r.checkedAt)<=now.getTime()&&now.getTime()-Date.parse(r.checkedAt)<48*3600000)return {status:r.status,reason:r.reason,checkedAt:r.checkedAt};
    return {status:'UNVERIFIED',reason:'賣家的聯絡方式還在確認。',checkedAt:null};
}
// Installed Apps up to 2.0.27 reject a source item carrying any field they do not know, so nothing
// opened there once this one was always sent. Send it only when there is a case to show.
const scamCaseField = (canonicalUrl: string): { scamCaseUrl?: string } => { const url = scamCaseUrlFor(canonicalUrl); return url ? { scamCaseUrl: url } : {}; };
export function leadDTO(r: ExternalSourceLead, presentation = false, photosV2 = false) { return { ...(presentation ? {media: photosV2?sourceLeadMediaDTO(r):sourceLeadMediaDTO(r).slice(0,8),...(photosV2?{photoCompleteness:photoCompleteness(r,sourceLeadMediaDTO(r))}:{}),contactRouting:contactRoutingDTO(r)} : {}), id: r.id, kind: 'SOURCE_LEAD', ...(object(r.evidence).observedListing ? {dateBasis:'FIRST_OBSERVED',firstObservedAt:object(r.evidence).observedListing.firstObservedAt} : {}), ...(isCountyIllustration(r.evidence)?{locationPrecision:'COUNTY_ILLUSTRATION'}:isContactLocation(r.evidence)?{locationPrecision:'CONTACT_FOR_LOCATION'}:{}), title: r.title, summary: shownSummary(r.summary), canonicalUrl: r.canonicalUrl, ...scamCaseField(r.canonicalUrl), county: r.county, district: r.district, publicPlaceName: r.publicPlaceName, publicAddress: r.publicAddress, latitude: r.latitude, longitude: r.longitude, postedEarliestAt: r.postedEarliestAt, postedLatestAt: r.postedLatestAt, checkedAt: r.checkedAt, stockStatus: 'UNKNOWN', qualifiedSupply: false, checkoutEnabled: false, publicFacts: shownFacts(object(r.evidence).publicFacts ?? null), coordinateSourceUrl: object(r.evidence).coordinateSourceUrl ?? null, coordinateAttribution: object(r.evidence).coordinateNodeVersion ? { text: '© OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright', license: 'ODbL-1.0', licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/' } : null, notice: (presentation&&!photosV2&&sourceLeadMediaDTO(r).length>8?'此舊版最多顯示8張；完整商品圖片請使用最新版網頁。':'')+(isCountyIllustration(r.evidence)?'概略位置，非取貨點；縣市示意座標不代表商品、賣家或可面交位置，庫存與交易待確認。':isContactLocation(r.evidence)?CONTACT_LOCATION_NOTICE:'來源線索，庫存與交易待確認；公共面交點不是賣家或商品所在位置。') }; }
export type LeadEvent = {
    requestId: string;
    action: string;
    text?: string;
    consent?: boolean;
    at: string;
    questionIds?: string[];
    payloadHash?: string;
    reservationId?: string;
};
// When a 代問 room last changed for the person: the latest question sent or changed, seller reply, send receipt, or the room's
// creation. Opening a reply (the read marker) is not activity. The inbox is sorted by this, newest first (Hank 2026-12-03).
export function inquiryActivityAt(r: { createdAt: Date; events: unknown; delivery: unknown }) {
    let latest = r.createdAt.getTime();
    const later = (value: unknown) => { const t = typeof value === 'string' ? Date.parse(value) : NaN; if (Number.isFinite(t) && t > latest) latest = t; };
    for (const e of Array.isArray(r.events) ? r.events : []) later((e as { at?: unknown } | null)?.at);
    later((r.delivery as { receipt?: { sentAt?: unknown } } | null)?.receipt?.sentAt);
    return new Date(latest);
}
/** The person's rooms newest activity first (ties by id), as {id, activityAt}. */
export function inquiryInboxOrder(rows: { id: string; createdAt: Date; events: unknown; delivery: unknown }[]) {
    return rows.map(r => ({ id: r.id, activityAt: inquiryActivityAt(r) }))
        .sort((a, b) => b.activityAt.getTime() - a.activityAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
export const isInquiryQuestion = (event: Pick<LeadEvent, 'action'>) => ['ASK', 'REVISE', 'REOPEN'].includes(event.action);
export function currentInquiryQuestions(events: LeadEvent[]) {
    let start = 0;
    events.forEach((event, index) => {
        if (event.action === 'CANCEL') start = index + 1;
        if (event.action === 'REVISE' || event.action === 'REOPEN') start = index;
    });
    return events.slice(start).filter(isInquiryQuestion);
}
export function transferSnapshot(lead: ExternalSourceLead, events: LeadEvent[]) { return { leadId: lead.id, contentHash: lead.contentHash, canonicalUrl: lead.canonicalUrl, questions: currentInquiryQuestions(events).map(e => ({ requestId: e.requestId, text: e.text })) }; }
export function routeCurrent(lead: ExternalSourceLead, now = new Date()) { try {
    const r = object(lead.sellerRoute);
    // A route without a kind is a legacy direct-message route (Facebook, EClaw, e-mail); a platform channel needs its kind.
    const kindOk = r.routeKind === undefined ? ['FACEBOOK_UI', 'ECLAW', 'EMAIL'].includes(r.channel) : publicCommentRoute(r, lead.canonicalUrl) || platformRoute(r, lead.canonicalUrl);
    return kindOk && r.leadId === lead.id && r.contentHash === lead.contentHash && r.sourceUrl === lead.canonicalUrl && ['FACEBOOK_UI', 'ECLAW', 'EMAIL', ...PLATFORM_CHANNELS].includes(r.channel) && ref(r.identityEvidenceRef) && ref(r.routeEvidenceRef) && publicUrl(r.publicRouteUrl) && date(r.verifiedAt) <= now && now.getTime() - date(r.verifiedAt).getTime() < 24 * 3600000;
}
catch {
    return false;
} }
