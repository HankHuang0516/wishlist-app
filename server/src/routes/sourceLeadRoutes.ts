import { beforeToStore } from '../lib/recordEventBefore';
import { queuePush } from '../lib/pushOutbox';
import { reserveInquiry, InquiryAllowanceError } from '../lib/inquiryAllowance';
import { refreshBilling, verifiedPremium } from '../lib/billingService';
import { BillingError } from '../lib/billingCatalog';
import { listingCreationGate, ListingCreationError } from '../lib/listingCreation';
import {createSourceReferenceEvidenceRoutes} from './sourceReferenceEvidenceRoutes';
import {createSourceLeadRecordRoutes} from './sourceLeadRecordRoutes';
import {recordSnapshot} from '../lib/sourceLeadRecords';
import {randomUUID} from 'crypto';
import {beginInquiryFollowup,deliveryHistory,pendingRoundQuestions,findDeliveredRound,reopenInquiryDelivery} from '../lib/sourceInquiryRounds';
import { createSemiAutoImportRoutes } from './semiAutoImportRoutes';
import {photoCompleteness} from '../lib/sourcePhotoInventory';
import {isCountyIllustration} from '../lib/sourceCountyIllustration';
import {isContactLocation} from '../lib/sourceContactLocation';
import { warmThumbnails } from '../lib/mediaWarm';
import { photoCacheControl } from '../lib/mediaCachePolicy';
import {activePublicCommentRoute,publicCommentRoute,publicCommentPayload,relayIdentity,WISHLIST_PAGE_ID,RELAY_PAGE_ID} from '../lib/sourcePublicComment';
import { privateContactField } from '../lib/listingPolicy';
import { sourceLeadMedia, sourceLeadMediaDTO } from '../lib/sourceLeadMedia';
import { ListingFlickrStorage } from '../lib/listingFlickrStorage';
import { Router, Response } from 'express';
import { catalogReady, catalogSourceCount, catalogSourceMap } from '../lib/publicCatalog';
import { scanSourceMap } from '../lib/sourceLeadMap';
import { publicLeadList } from '../lib/publicLeadList';
import {sourceLeadLimits} from '../middleware/sourceLeadLimits';
import rateLimit from 'express-rate-limit';
import { Prisma } from '@prisma/client';
import prisma from '../lib/prisma';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { marketplaceAdmin } from '../middleware/marketplaceAdmin';
import { isListingId } from '../lib/listingRules';
import { LeadError, object, exact, parseLead, leadCurrent, leadDTO, digest, transferSnapshot, routeCurrent, contactRoutingDTO, publicUrl, ref, date, LeadEvent, inquiryInboxOrder } from '../lib/sourceLeadRules';
import { PLATFORM_CHANNELS, platformRoute, platformMessagePayload, platformRelayIdentity, buyerChannel, relayLevel, type RelayLevel } from '../lib/sourcePlatformRelay';
import { giftPrepare, giftDelivered, giftReplyRoom, giftReplied, giftRoundOf, leadIsGift, testBuyer } from '../lib/giftRound';
import { reservationExpiresAt, reservationExpired, parseNotSentProof, cancelledTextUnsendableSince, transferExpiredFlag, deliveryReviewRequired, supersededReservation, reservationHistoryOf } from '../lib/transferReservation';
import { giftView } from '../lib/giftNotice';
import { refreshScamBlacklist, scamCaseUrlFor } from '../lib/scamBlacklist';
const enabled = () => process.env.SOURCE_LEADS_PUBLIC_ENABLED === '1';
const fail = (res: Response, e: unknown) => {
    if (e instanceof InquiryAllowanceError) return res.status(403).json({ error: e.message, errorCode: e.code, resetsAt: e.resetsAt.toISOString() });
    if (e instanceof ListingCreationError) return res.status(e.status).json({ errorCode: e.code });
    if (e instanceof BillingError) return res.status(e.status).json({ errorCode: e.code });
    return res.status(e instanceof LeadError ? 409 : 503).json({ errorCode: e instanceof LeadError ? e.message : 'SOURCE_LEAD_UNAVAILABLE' });
};
// Preserve seller identity across renewed route checks without rewriting the original send receipt.
const sellerBindingHash=(value:unknown)=>{const r=object(value);return digest(Object.fromEntries(['leadId','contentHash','sourceUrl','channel','publicRouteUrl','identityEvidenceRef'].map(k=>[k,r[k]])));};
const commentQuestions=(qs:any[])=>qs.map((q:any)=>q.text);
// The text the server writes for the route, Facebook comment or platform page; a route of neither kind gets none.
// A gift round's comment also says how many people want it (giftRound.ts); the reservation keeps that count.
const outboundPayload=(lead:any,qs:any[],queue?:any)=>publicCommentRoute(lead.sellerRoute,lead.canonicalUrl)?{publicComment:publicCommentPayload(lead.sellerRoute,lead.canonicalUrl,lead.title,commentQuestions(qs),queue)}:platformRoute(lead.sellerRoute,lead.canonicalUrl)?{platformMessage:platformMessagePayload(lead.sellerRoute,lead.canonicalUrl,lead.title,commentQuestions(qs),queue)}:{};
const serverWritten=(lead:any)=>publicCommentRoute(lead.sellerRoute,lead.canonicalUrl)||platformRoute(lead.sellerRoute,lead.canonicalUrl);
// giftAware (gift=1): the room's place in a gift round; older clients reject fields they do not know.
const dto = (r: any, l: any, presentation = false, progress = false, platformAware: RelayLevel = 0, giftAware = false) => ({ ...(progress && r.delivery?.transferIssue?.code === 'FACEBOOK_COMMENT_REJECTED' ? { transferIssue: { code: 'FACEBOOK_COMMENT_REJECTED', checkedAt: r.delivery.transferIssue.checkedAt, originalPostUrl: l.canonicalUrl } } : {}), id: r.id, leadId: r.leadId, state: r.state, available: enabled() && leadCurrent(l) && r.leadContentHash === l.contentHash, events: (r.events as LeadEvent[]).filter(e => presentation || e.action !== 'SELLER_REPLY').map(({ requestId, action, text, at, reservationId }) => ({ requestId, action, text, at, ...(presentation&&reservationId?{reservationId}:{}) })), transferHash: digest(transferSnapshot(l, r.events as LeadEvent[])), routeVerified: routeCurrent(l), delivered: !!r.delivery?.receipt, delivery: r.delivery?.receipt ? { at: r.delivery.receipt.sentAt, channel: buyerChannel(r.delivery.receipt.channel, platformAware), verification: 'MANUAL_UI_RECEIPT' } : null, ...(giftAware ? giftView(r) : {}), checkoutEnabled: false, orderCreated: false, notice: 'Agent 只協助收件；未核原賣家路由前不發送，不代表在售或成交。' });
export function createSourceLeadAdmin(getCredential: () => unknown = () => process.env.ADMIN_API_KEY) {
    const router = Router();
    router.use(marketplaceAdmin(getCredential));
    router.use((_q, r, n) => { r.set('Cache-Control', 'private, no-store'); n(); });
    // Requests already admitted by adminRequestBudget (verified x-admin-key, 6000/15min) skip this per-IP burst cap;
    // parallel platform schedules share one IP and routinely exceed 30/min. Anything else keeps the 30/min guard.
    router.use(rateLimit({ windowMs: 60000, limit: 30, skip: (_q, r) => r.locals.verifiedAdminRequest === true,
        message: { errorCode: 'ADMIN_ROUTE_RATE_LIMIT' } }));
    router.get('/relay-identity', (_req, res) => res.json({ ...relayIdentity(), platforms: platformRelayIdentity() }));
    router.use('/records',createSourceLeadRecordRoutes());
    router.use('/reference-evidence',createSourceReferenceEvidenceRoutes());
    router.use('/pending-imports', createSemiAutoImportRoutes(getCredential));
    router.post('/import', async (req, res) => {
        try {
            const b = object(req.body);
            exact(b, ['items', 'dryRun']);
            if (!Array.isArray(b.items) || !b.items.length || b.items.length > 20 || typeof b.dryRun !== 'boolean')
                throw new LeadError('ONE_TO_20_LEADS_REQUIRED');
            const rows = b.items.map((r: any) => parseLead(r));
            if (new Set(rows.map((r: any) => r.archiveItemId)).size !== rows.length)
                throw new LeadError('DUPLICATE_ARCHIVE_ID');
            await refreshScamBlacklist(); // 進交易前預熱，避免持鎖等外部抓取
            const result = await prisma.$transaction(async (tx) => {
                await tx.$executeRaw `SELECT pg_advisory_xact_lock(73009260930::bigint)`;
                for (const row of rows) {
                    const old = await tx.externalSourceLead.findUnique({ where: { archiveItemId: row.archiveItemId } });
                    if(old&&(old.recordOrigin==='DB_MASTER'||old.pendingFacts!=null))throw new LeadError('DB_RECORD_USE_RECORDS_ROUTE');
                    // 疑似詐騙黑名單：新貼文不收（已收錄的舊件照常更新、標紅字不撤下）。dryRun 也擋，避免驗證通過卻匯入失敗。
                    if(!old&&scamCaseUrlFor(row.canonicalUrl))throw new LeadError('SCAM_BLACKLISTED');
                    const newMedia=(row.evidence as any).media;
                    const oldMedia=(old?.evidence as any)?.media;
                    if(((Array.isArray(newMedia)&&newMedia.length)||(Array.isArray(oldMedia)&&oldMedia.length))&&(!old||digest(newMedia??[])!==digest(oldMedia??[]))&&photoCompleteness(row,sourceLeadMedia(row)).status!=='IMPORTED_COMPLETE')
                        throw new LeadError('SOURCE_PHOTO_COMPLETENESS_REQUIRED');
                    if (old && (old.libraryFileId !== row.libraryFileId || old.canonicalUrl !== row.canonicalUrl || (old.archiveVersion===null||old.archiveVersion > row.archiveVersion) || old.status === 'WITHDRAWN' || (old.archiveVersion === row.archiveVersion && (old.archiveSha256 !== row.archiveSha256 || old.contentHash !== row.contentHash))))
                        throw new LeadError('STALE_OR_CONFLICTING_LEAD');
                }
                const candidates=await tx.externalSourceLead.findMany({select:{archiveItemId:true,canonicalUrl:true,evidence:true}});
                const merged=new Map(candidates.map(r=>[r.archiveItemId,r]));
                for(const row of rows)merged.set(row.archiveItemId,row);
                const touched=new Set(rows.map(r=>r.archiveItemId));
                const sourceOwners=new Map<string,string>(),flickrOwners=new Map<string,string>(),mediaOwners=new Map<string,string>();
                for(const row of merged.values())for(const m of (Array.isArray((row.evidence as any)?.media)?(row.evidence as any).media:[])){
                    for(const [map,key] of [[sourceOwners,m.sourcePhotoId?row.canonicalUrl+'|'+m.sourcePhotoId:null],[flickrOwners,m.flickrPhotoId],[mediaOwners,m.id]] as [Map<string,string>,string|null][]){
                        if(!key)continue;const owner=map.get(key);if(owner&&owner!==row.archiveItemId&&(touched.has(owner)||touched.has(row.archiveItemId)))throw new LeadError('SOURCE_PHOTO_CROSS_ITEM_CONFLICT');map.set(key,row.archiveItemId);
                    }
                }
                if (b.dryRun)
                    return { validatedCount: rows.length, persistedCount: 0 };
                const ids = [];
                for (const row of rows) {
                    const old = await tx.externalSourceLead.findUnique({ where: { archiveItemId: row.archiveItemId } });
                    const r = await tx.externalSourceLead.upsert({ where: { archiveItemId: row.archiveItemId }, create: row, update: { ...row, ...(old?.contentHash !== row.contentHash ? { sellerRoute: Prisma.DbNull } : {}) } });
                    ids.push(r.id);
                }
                return { validatedCount: rows.length, persistedCount: rows.length, ids };
            });
            return res.json({ ...result, qualifiedSupplyCount: 0 });
        }
        catch (e) {
            return fail(res, e);
        }
    });
    router.post('/:id/withdraw', async (req, res) => { try {
        if (!isListingId(req.params.id))
            throw new LeadError('INVALID_LEAD');
        const b = object(req.body);
        exact(b, ['reasonRef']);
        if (!ref(b.reasonRef))
            throw new LeadError('REASON_REQUIRED');
        const actorHeader = req.headers['x-mcp-actor-key-id'];
        const actorKeyId = typeof actorHeader === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(actorHeader) ? actorHeader : null;
        await prisma.$transaction(async (tx) => { await tx.$executeRaw `SELECT id FROM "ExternalSourceLead" WHERE id=${req.params.id} FOR UPDATE`; const row = await tx.externalSourceLead.findUniqueOrThrow({ where: { id: String(req.params.id) } }); const saved = await tx.externalSourceLead.update({ where: { id: row.id }, data: { status: 'WITHDRAWN', evidence: { ...object(row.evidence), withdrawalRef: b.reasonRef } } });
            // History records the withdrawal and, for MCP calls, which worker key did it.
            // Only DB_MASTER records get a SourceLeadRecordEvent, like SAVE/PUBLISH/REOPEN/PHOTOS:
            // the event FK is onDelete Restrict, so writing one for a general (ARCHIVE) lead would
            // block any later deletion of that lead. General leads keep evidence.withdrawalRef.
            if (row.recordOrigin === 'DB_MASTER') await tx.sourceLeadRecordEvent.create({ data: { actorKeyId, leadId: saved.id, operationId: randomUUID(), action: 'WITHDRAW', requestHash: digest({ action: 'WITHDRAW', id: saved.id, reasonRef: b.reasonRef }), appliedRevision: saved.recordRevision, beforeSnapshot: await beforeToStore(tx, row), afterSnapshot: JSON.parse(JSON.stringify({ record: recordSnapshot(saved), result: { withdrawn: true, reasonRef: b.reasonRef } })) } }); });
        return res.json({ withdrawn: true });
    }
    catch (e) {
        return fail(res, e);
    } });
    router.post('/:id/seller-route', async (req, res) => {
        try {
            const b = object(req.body);
            exact(b, ['leadId', 'contentHash', 'sourceUrl', 'channel', 'publicRouteUrl', 'identityEvidenceRef', 'routeEvidenceRef', 'confirmOriginalSeller','routeKind','actingPageId','actingAccountRef']);
            if (!isListingId(req.params.id) || b.leadId !== req.params.id || b.confirmOriginalSeller !== true || !['FACEBOOK_UI', 'ECLAW', 'EMAIL', ...PLATFORM_CHANNELS].includes(b.channel) || !ref(b.identityEvidenceRef) || !ref(b.routeEvidenceRef))
                throw new LeadError('VERIFIED_ORIGINAL_SELLER_REQUIRED');
            const url = publicUrl(b.publicRouteUrl), host = new URL(url).hostname, platform = PLATFORM_CHANNELS.includes(b.channel);
            // A platform route asks on the item's own page from our account there; it carries no Facebook page.
            if (platform ? b.actingPageId !== undefined || !platformRoute({...b,publicRouteUrl:url},b.sourceUrl) : b.actingAccountRef !== undefined) throw new LeadError('BOUND_PLATFORM_PAGE_REQUIRED');
            if (!platform && b.routeKind !== undefined && !activePublicCommentRoute({...b,publicRouteUrl:url},b.sourceUrl)) throw new LeadError('BOUND_PAGE_POST_REQUIRED');
            if (b.channel === 'FACEBOOK_UI' && b.routeKind !== 'PUBLIC_COMMENT' && (!['www.facebook.com', 'm.me'].includes(host) || new URL(url).pathname.startsWith('/groups/')))
                throw new LeadError('GROUP_AUTHOR_IS_NOT_MESSAGING_ROUTE');
            if (b.channel === 'ECLAW' && host !== 'eclawbot.com')
                throw new LeadError('INVALID_ECLAW_ROUTE');
            await prisma.$transaction(async (tx) => { await tx.$executeRaw `SELECT id FROM "ExternalSourceLead" WHERE id=${req.params.id} FOR UPDATE`; const l = await tx.externalSourceLead.findUniqueOrThrow({ where: { id: String(req.params.id) } }); if (!leadCurrent(l) || b.contentHash !== l.contentHash || b.sourceUrl !== l.canonicalUrl)
                throw new LeadError('LEAD_BINDING_MISMATCH'); await tx.externalSourceLead.update({ where: { id: l.id }, data: { sellerRoute: { leadId: l.id, contentHash: l.contentHash, sourceUrl: l.canonicalUrl, channel: b.channel, publicRouteUrl: url, identityEvidenceRef: b.identityEvidenceRef, routeEvidenceRef: b.routeEvidenceRef, ...(platform?{routeKind:b.routeKind,actingAccountRef:b.actingAccountRef}:b.routeKind==='PUBLIC_COMMENT'?{routeKind:b.routeKind,actingPageId:b.actingPageId}:{}), verifiedAt: new Date().toISOString() } } }); });
            return res.json({ verified: true, outboundSent: false });
        }
        catch (e) {
            return fail(res, e);
        }
    });
    router.post('/:id/seller-route-review',async(req,res)=>{try{
        const b=object(req.body);exact(b,['leadId','sourceUrl','contentHash','status','identityEvidenceRef','routeEvidenceRef','reason','checkedAt']);
        const checked=date(b.checkedAt);
        if(!isListingId(req.params.id)||b.leadId!==req.params.id||!['UNAVAILABLE','UNVERIFIED'].includes(b.status)||!ref(b.identityEvidenceRef)||!ref(b.routeEvidenceRef)||typeof b.reason!=='string'||!b.reason.trim()||b.reason.length>240||privateContactField({title:b.reason})||/[\u0000-\u001f\u007f]/.test(b.reason)||checked>new Date()||Date.now()-checked.getTime()>48*3600000)throw new LeadError('BOUND_ROUTE_REVIEW_REQUIRED');
        const result=await prisma.$transaction(async tx=>{await tx.$executeRaw`SELECT id FROM "ExternalSourceLead" WHERE id=${req.params.id} FOR UPDATE`;const lead=await tx.externalSourceLead.findUniqueOrThrow({where:{id:String(req.params.id)}});
            if(lead.canonicalUrl!==b.sourceUrl||lead.contentHash!==b.contentHash)throw new LeadError('LEAD_BINDING_MISMATCH');
            const next=await tx.externalSourceLead.update({where:{id:lead.id},data:{sellerRoute:{...b,checkedAt:checked.toISOString()}}});return {contactRouting:contactRoutingDTO(next),routeVerified:false,outboundSent:false};
        });return res.json(result);
    }catch(e){return fail(res,e);}});
    router.get('/inquiries', async (req, res) => { try {
        if (Object.keys(req.query).some(k => !['cursor'].includes(k)) || (req.query.cursor && !isListingId(req.query.cursor)))
            throw new LeadError('INVALID_CURSOR');
        const rows = await prisma.sourceLeadInquiry.findMany({ include:{lead:true,buyer:{select:{id:true,email:true,name:true}}}, orderBy: { id: 'asc' }, take: 26, ...(req.query.cursor ? { cursor: { id: String(req.query.cursor) }, skip: 1 } : {}) });
        return res.json({ items: rows.slice(0, 25).map(({lead,buyer,...room})=>({...room,transferExpired:transferExpiredFlag(room.state,room.delivery),buyerTest:testBuyer(buyer),source:{id:lead.id,archiveItemId:lead.archiveItemId,canonicalUrl:lead.canonicalUrl,title:lead.title,contactRouting:contactRoutingDTO(lead),contentHash:lead.contentHash,sellerRoute:lead.sellerRoute}})), nextCursor: rows.length > 25 ? rows[24].id : null });
    }
    catch (e) {
        return fail(res, e);
    } });
    router.post('/inquiries/:id/prepare-transfer', async (req, res) => {
        try {
            const b = object(req.body);
            exact(b, ['requestId', 'reprepareProof']);
            if (!enabled() || !isListingId(req.params.id) || !isListingId(b.requestId))
                throw new LeadError('TRANSFER_DISABLED_OR_INVALID');
            const result = await prisma.$transaction(async (tx) => {
                const first = await tx.sourceLeadInquiry.findUniqueOrThrow({ where: { id: String(req.params.id) } });
                await tx.$executeRaw `SELECT id FROM "ExternalSourceLead" WHERE id=${first.leadId} FOR UPDATE`;
                await tx.$executeRaw `SELECT id FROM "SourceLeadInquiry" WHERE id=${first.id} FOR UPDATE`;
                const r = await tx.sourceLeadInquiry.findUniqueOrThrow({ where: { id: first.id }, include: { lead: true } });
                if (object(r.lead.sellerRoute).routeKind !== undefined && !serverWritten(r.lead)) throw new LeadError('PUBLIC_COMMENT_IDENTITY_RECHECK_REQUIRED');
                if (!serverWritten(r.lead) && transferSnapshot(r.lead,r.events as unknown as LeadEvent[]).questions.some(e=>privateContactField({title:e.text??''}))) throw new LeadError('PRIVATE_CONTACT_NOT_FORWARDED');
                const snapshot = transferSnapshot(r.lead, r.events as unknown as LeadEvent[]), payloadHash = digest(snapshot), prior = r.delivery ? object(r.delivery) : null, outboundQuestions=pendingRoundQuestions(snapshot,r.delivery);
                // After Wishlist.AI could not comment on this post, the round goes out as 兩隻小豬 only.
                if (prior?.fallbackFrom && object(r.lead.sellerRoute).actingPageId === prior.fallbackFrom) throw new LeadError('FALLBACK_IDENTITY_REQUIRED');
                // Re-prepare (board 1449): only an expired, unsent reservation, only with fresh proof the
                // original post carries none of our comments, and never after the buyer cancelled, a
                // delivery/rejection was recorded, or the room waits for review. The row lock above
                // serialises two re-prepares: the second sees the new unexpired reservation and stops.
                let reprepare: { proof: ReturnType<typeof parseNotSentProof> } | null = null;
                if (prior?.reservation) {
                    const old = prior.reservation;
                    if (r.state !== 'TRANSFER_RESERVED' || prior.receipt || prior.transferIssue) {
                        if (b.reprepareProof !== undefined) throw new LeadError('REPREPARE_NOT_ALLOWED');
                        throw new LeadError('TRANSFER_ALREADY_RESERVED_OR_CLOSED');
                    }
                    if (!reservationExpired(old)) {
                        if (old.id === b.requestId && b.reprepareProof === undefined)
                            return { reservation: old, snapshot, outboundQuestions, route: r.lead.sellerRoute, ...outboundPayload(r.lead,outboundQuestions,old.giftQueue), outboundSent: false };
                        if (b.reprepareProof !== undefined) throw new LeadError('REPREPARE_NOT_EXPIRED');
                        throw new LeadError('TRANSFER_ALREADY_RESERVED_OR_CLOSED');
                    }
                    if (old.id === b.requestId) throw new LeadError(b.reprepareProof === undefined ? 'TRANSFER_ALREADY_RESERVED_OR_CLOSED' : 'REPREPARE_NEW_REQUEST_ID_REQUIRED');
                    reprepare = { proof: parseNotSentProof(b.reprepareProof, old.id, old.expiresAt) };
                } else if (b.reprepareProof !== undefined) throw new LeadError('REPREPARE_NOT_ALLOWED');
                // After the re-prepare state checks: a cancelled room has no pending question, but a
                // re-prepare attempt there must still answer REPREPARE_NOT_ALLOWED, not this.
                if(!outboundQuestions.length)throw new LeadError('NO_NEW_QUESTION_FOR_ROUND');
                if ((reprepare ? r.consentHash !== payloadHash : r.state !== 'WAITING_ROUTE' || r.consentHash !== payloadHash) || r.leadContentHash !== r.lead.contentHash || !leadCurrent(r.lead) || !routeCurrent(r.lead))
                    throw new LeadError('CURRENT_CONSENT_AND_ROUTE_REQUIRED');
                if(deliveryHistory(prior).some(r=>r.reservation.id===b.requestId)||supersededReservation(prior,b.requestId))throw new LeadError('OLD_ROUND_RESERVATION');
                // A gift is asked once for everyone: join its delivered round, or count the others waiting now (giftRound.ts).
                // Re-preparing recounts the waiting rooms; a gift already asked in a delivered round is never asked again.
                if (reprepare && leadIsGift(r.lead) && await giftRoundOf(tx, r.leadId)) throw new LeadError('GIFT_ROUND_ALREADY_DELIVERED');
                const gift = leadIsGift(r.lead) ? await giftPrepare(tx, r) : null;
                if (gift && 'noSend' in gift) return { noSend: gift.noSend, outboundSent: false, room: dto(await tx.sourceLeadInquiry.findUniqueOrThrow({ where: { id: r.id } }), r.lead, true) };
                const preparedAt = new Date();
                const reservation = { questionIds:outboundQuestions.map((q:any)=>q.requestId), roundNumber:deliveryHistory(prior).length+1, id: b.requestId, leadId: r.leadId, sourceUrl: r.lead.canonicalUrl, payloadHash, routeHash: digest(r.lead.sellerRoute), channel: object(r.lead.sellerRoute).channel, sellerBindingHash:sellerBindingHash(r.lead.sellerRoute), preparedAt: preparedAt.toISOString(), expiresAt: reservationExpiresAt(preparedAt), ...(gift ? { giftAskers: gift.askers, giftQueue: gift.queue } : {}) };
                // The superseded reservation moves to history, never deleted, so a late delivery
                // registration against it can be recognised, blocked and shown to admins.
                const delivery = reprepare
                    ? { ...(prior??{}), reservation, reservationHistory: [...reservationHistoryOf(prior), { reservation: prior!.reservation, proof: reprepare.proof, repreparedAt: preparedAt.toISOString(), supersededBy: reservation.id }] }
                    : { ...(prior??{}), reservation };
                await tx.sourceLeadInquiry.update({ where: { id: r.id }, data: { state: 'TRANSFER_RESERVED', delivery } });
                return { reservation, snapshot, outboundQuestions, route: r.lead.sellerRoute, ...outboundPayload(r.lead,outboundQuestions,gift?.queue), outboundSent: false };
            });
            return res.json(result);
        }
        catch (e) {
            return fail(res, e);
        }
    });
    router.get('/inquiries/:id/transfer-preflight', async (req, res) => {
        try {
            if (!enabled() || !isListingId(req.params.id))
                throw new LeadError('TRANSFER_DISABLED');
            const r = await prisma.sourceLeadInquiry.findUniqueOrThrow({ where: { id: String(req.params.id) }, include: { lead: true } }), saved = r.delivery ? object(r.delivery) : {}, v = saved.reservation;
            if (object(r.lead.sellerRoute).routeKind !== undefined && !serverWritten(r.lead)) throw new LeadError('PUBLIC_COMMENT_IDENTITY_RECHECK_REQUIRED');
            if (r.state !== 'TRANSFER_RESERVED' || !v || Date.parse(v.expiresAt) <= Date.now() || !leadCurrent(r.lead) || !routeCurrent(r.lead) || r.consentHash !== v.payloadHash || r.consentHash !== digest(transferSnapshot(r.lead, r.events as unknown as LeadEvent[])) || v.routeHash !== digest(r.lead.sellerRoute))
                throw new LeadError('TRANSFER_STOP_REQUIRED');
            const outboundQuestions=pendingRoundQuestions(transferSnapshot(r.lead,r.events as unknown as LeadEvent[]),r.delivery);
            return res.json({ reservation: v, snapshot: transferSnapshot(r.lead, r.events as unknown as LeadEvent[]), outboundQuestions, route: r.lead.sellerRoute, ...outboundPayload(r.lead,outboundQuestions,v.giftQueue), preflightAt: new Date().toISOString(), outboundSent: false, notice: 'Immediately recheck before the normal UI send; cancellation and external UI cannot be atomic. If uncertain stop, never retry send.' });
        }
        catch (e) {
            return fail(res, e);
        }
    });
    router.post('/inquiries/:id/delivery', async (req, res) => {
        try {
            const b = object(req.body);
            exact(b, ['requestId', 'reservationId', 'payloadHash', 'routeHash', 'leadId', 'sourceUrl', 'channel', 'receiptRef', 'sentAt', 'outcome']);
            if (!isListingId(req.params.id) || !isListingId(b.requestId) || !isListingId(b.reservationId) || !ref(b.receiptRef) || b.outcome !== 'CONFIRMED_SENT')
                throw new LeadError('CONFIRMED_UI_RECEIPT_REQUIRED');
            const sentAt = date(b.sentAt);
            if (sentAt > new Date() || Date.now() - sentAt.getTime() > 24 * 3600000)
                throw new LeadError('RECENT_UI_RECEIPT_REQUIRED');
            const result = await prisma.$transaction(async (tx) => {
                const first = await tx.sourceLeadInquiry.findUniqueOrThrow({ where: { id: String(req.params.id) } });
                await tx.$executeRaw `SELECT id FROM "ExternalSourceLead" WHERE id=${first.leadId} FOR UPDATE`;
                await tx.$executeRaw `SELECT id FROM "SourceLeadInquiry" WHERE id=${first.id} FOR UPDATE`;
                const r = await tx.sourceLeadInquiry.findUniqueOrThrow({ where: { id: first.id }, include: { lead: true } }), saved = r.delivery ? object(r.delivery) : {}, v = saved.reservation;
                // A superseded reservation (re-prepared after expiry) can never be registered as
                // delivered: record the attempt for admins and block it, committed before the 409.
                const superseded=supersededReservation(saved,b.reservationId);
                if(superseded&&b.leadId===superseded.leadId&&b.sourceUrl===superseded.sourceUrl){
                    const attempts=Array.isArray(saved.supersededDeliveryAttempts)?saved.supersededDeliveryAttempts:[];
                    if(!attempts.some((a:any)=>a.receipt?.requestId===b.requestId))
                        await tx.sourceLeadInquiry.update({where:{id:r.id},data:{delivery:{...saved,supersededDeliveryAttempts:[...attempts,{receipt:b,recordedAt:new Date().toISOString(),code:'SUPERSEDED_RESERVATION_DELIVERY'}]}}});
                    return { supersededDeliveryBlocked: true };
                }
                if (saved.transferIssue) throw new LeadError('TRANSFER_ISSUE_REQUIRES_REVIEW');
                const priorRound=findDeliveredRound(saved,b.reservationId);
                if(priorRound){if(digest(priorRound.receipt)!==digest(b))throw new LeadError('DELIVERY_ALREADY_RECORDED');return dto(r,r.lead);}
                if (saved.receipt) {
                    if (digest(saved.receipt) !== digest(b))
                        throw new LeadError('DELIVERY_ALREADY_RECORDED');
                    return dto(r, r.lead);
                }
                if (!v || !(['TRANSFER_RESERVED', 'CANCEL_REQUESTED'].includes(r.state) || (r.state === 'CANCELLED' && saved.notSentClosure)) || b.reservationId !== v.id || b.payloadHash !== v.payloadHash || b.leadId !== v.leadId || b.sourceUrl !== v.sourceUrl || b.routeHash !== v.routeHash || b.channel !== v.channel || sentAt < date(v.preparedAt))
                    throw new LeadError('DELIVERY_BINDING_MISMATCH');
                // Record actual confirmed receipt even after cancellation/withdrawal or a
                // kill switch. This is truthful audit, not permission for a new UI send.
                // Only-late still counts as delivered (board 1449): sent after the window but not
                // cancelled, consented content unchanged, lead still public, same route, and never
                // re-prepared. Cancel-then-send, changed content/route, or late after a re-prepare
                // stays flagged for review.
                const afterCancel = saved.cancelRequestedAt && sentAt >= date(saved.cancelRequestedAt), outsideWindow = sentAt > date(v.expiresAt), contextChanged = !enabled() || !leadCurrent(r.lead) || r.leadContentHash !== r.lead.contentHash || !routeCurrent(r.lead) || v.routeHash !== digest(r.lead.sellerRoute) || (r.state==='TRANSFER_RESERVED' && (r.consentHash !== v.payloadHash || digest(transferSnapshot(r.lead, r.events as unknown as LeadEvent[])) !== v.payloadHash));
                const reviewRequired = deliveryReviewRequired({ afterCancel: !!afterCancel, contextChanged, outsideWindow, reprepared: reservationHistoryOf(saved).length > 0 });
                const next = await tx.sourceLeadInquiry.update({ where: { id: r.id }, data: { state: reviewRequired ? 'DELIVERY_REQUIRES_REVIEW' : 'DELIVERED', delivery: { ...saved, receipt: b, reviewRequired, principal: 'EXISTING_ADMIN_MANUAL_UI' } } });
                await giftDelivered(tx, next);
                return dto(await tx.sourceLeadInquiry.findUniqueOrThrow({ where: { id: r.id } }), r.lead);
            });
            if ((result as any).supersededDeliveryBlocked) throw new LeadError('SUPERSEDED_RESERVATION_DELIVERY');
            return res.json(result);
        }
        catch (e) {
            return fail(res, e);
        }
    });
    // Buyer cancelled while reserved and the original post was checked: no comment of ours is
    // there, so close as CANCELLED instead of leaving the room waiting for review (board 1449).
    // Same proof format as re-prepare. If it later turns out it was sent, /delivery still records
    // the receipt and flags review (cancel-then-send), exactly as before.
    router.post('/inquiries/:id/transfer-not-sent', async (req, res) => {
        try {
            const b = object(req.body);
            exact(b, ['requestId', 'proof']);
            if (!isListingId(req.params.id) || !isListingId(b.requestId))
                throw new LeadError('TRANSFER_NOT_SENT_INVALID');
            const result = await prisma.$transaction(async (tx: any) => {
                const first = await tx.sourceLeadInquiry.findUniqueOrThrow({ where: { id: String(req.params.id) } });
                await tx.$executeRaw `SELECT id FROM "ExternalSourceLead" WHERE id=${first.leadId} FOR UPDATE`;
                await tx.$executeRaw `SELECT id FROM "SourceLeadInquiry" WHERE id=${first.id} FOR UPDATE`;
                const r = await tx.sourceLeadInquiry.findUniqueOrThrow({ where: { id: first.id }, include: { lead: true } }), saved = r.delivery ? object(r.delivery) : {}, v = saved.reservation;
                if (saved.notSentClosure) {
                    if (saved.notSentClosure.requestId !== b.requestId || digest(saved.notSentClosure.proof) !== digest(b.proof))
                        throw new LeadError('TRANSFER_NOT_SENT_ALREADY_RECORDED');
                    return dto(r, r.lead);
                }
                if (r.state !== 'CANCEL_REQUESTED' || !v || saved.receipt || saved.transferIssue)
                    throw new LeadError('TRANSFER_NOT_SENT_NOT_ALLOWED');
                const proof = parseNotSentProof(b.proof, v.id, cancelledTextUnsendableSince(saved));
                const next = await tx.sourceLeadInquiry.update({ where: { id: r.id }, data: { state: 'CANCELLED', delivery: { ...saved, notSentClosure: { requestId: b.requestId, proof, closedAt: new Date().toISOString() } } } });
                return dto(next, r.lead);
            });
            return res.json(result);
        }
        catch (e) {
            return fail(res, e);
        }
    });
    // Record an observed external rejection as progress, never as a seller reply or send receipt.
    // Hank 2026-11-30: when Wishlist.AI's comment is rejected or held for the group's review, the same round goes back to
    // WAITING_ROUTE once, to be asked as 兩隻小豬; a rejection of 兩隻小豬 stops further sends as before.
    router.post('/inquiries/:id/transfer-issue', async (req,res)=>{try{
        const b=object(req.body);
        exact(b,['requestId','reservationId','leadId','sourceUrl','actingPageId','actingAccountRef','commentId','checkedAt','code']);
        const at=date(b.checkedAt);
        // A platform page (露天, Dcard, 旋轉拍賣, 蝦皮) that refuses our question names our account there; a chat has no comment number.
        const onPlatform=b.code==='PLATFORM_MESSAGE_REJECTED';
        const who=onPlatform?b.actingPageId===undefined&&typeof b.actingAccountRef==='string'&&(b.commentId===undefined||typeof b.commentId==='string'&&/^\d{1,30}$/.test(b.commentId)):b.actingAccountRef===undefined&&typeof b.commentId==='string'&&/^\d+$/.test(b.commentId);
        if(!isListingId(req.params.id)||!isListingId(b.requestId)||!isListingId(b.reservationId)||!isListingId(b.leadId)||!['FACEBOOK_COMMENT_REJECTED','FACEBOOK_COMMENT_PENDING_REVIEW','PLATFORM_MESSAGE_REJECTED'].includes(b.code)||(b.code==='FACEBOOK_COMMENT_PENDING_REVIEW'&&b.actingPageId!==WISHLIST_PAGE_ID)||!who||at>new Date()||Date.now()-at.getTime()>48*3600000)throw new LeadError('BOUND_TRANSFER_ISSUE_REQUIRED');
        const result=await prisma.$transaction(async tx=>{
            const first=await tx.sourceLeadInquiry.findUniqueOrThrow({where:{id:String(req.params.id)}});
            await tx.$executeRaw`SELECT id FROM "ExternalSourceLead" WHERE id=${first.leadId} FOR UPDATE`;
            await tx.$executeRaw`SELECT id FROM "SourceLeadInquiry" WHERE id=${first.id} FOR UPDATE`;
            const r=await tx.sourceLeadInquiry.findUniqueOrThrow({where:{id:first.id},include:{lead:true}}),saved=r.delivery?object(r.delivery):{},v=saved.reservation,route=object(r.lead.sellerRoute);
            if(saved.transferIssue){if(digest(saved.transferIssue)!==digest(b))throw new LeadError('TRANSFER_ISSUE_ALREADY_RECORDED');return dto(r,r.lead,true,true);}
            const earlier=(Array.isArray(saved.issueHistory)?saved.issueHistory:[]).find((x:any)=>x.issue?.requestId===b.requestId);
            if(earlier){if(digest(earlier.issue)!==digest(b))throw new LeadError('TRANSFER_ISSUE_ALREADY_RECORDED');return {...dto(r,r.lead,true,true),fallbackPageId:RELAY_PAGE_ID};}
            if(saved.receipt||!v||!['TRANSFER_RESERVED','CANCEL_REQUESTED'].includes(r.state)||v.id!==b.reservationId||r.leadId!==b.leadId||v.leadId!==b.leadId||v.sourceUrl!==b.sourceUrl||r.lead.canonicalUrl!==b.sourceUrl||v.routeHash!==digest(route)||(onPlatform?!platformRoute(route,b.sourceUrl)||route.actingAccountRef!==b.actingAccountRef:!publicCommentRoute(route,b.sourceUrl)||route.actingPageId!==b.actingPageId)||at<date(v.preparedAt))throw new LeadError('TRANSFER_ISSUE_BINDING_MISMATCH');
            if(route.actingPageId===WISHLIST_PAGE_ID&&!saved.fallbackFrom&&r.state==='TRANSFER_RESERVED'){
                const {reservation:ignored,...rest}=saved;
                const next=await tx.sourceLeadInquiry.update({where:{id:r.id},data:{state:'WAITING_ROUTE',delivery:{...rest,fallbackFrom:WISHLIST_PAGE_ID,issueHistory:[...(Array.isArray(saved.issueHistory)?saved.issueHistory:[]),{issue:b,reservation:v}]}}});
                return {...dto(next,r.lead,true,true),fallbackPageId:RELAY_PAGE_ID};
            }
            if(!['FACEBOOK_COMMENT_REJECTED','PLATFORM_MESSAGE_REJECTED'].includes(b.code))throw new LeadError('TRANSFER_ISSUE_BINDING_MISMATCH');
            const next=await tx.sourceLeadInquiry.update({where:{id:r.id},data:{state:'DELIVERY_REQUIRES_REVIEW',delivery:{...saved,transferIssue:b,reviewRequired:true}}});
            return dto(next,r.lead,true,true);
        });return res.json(result);
    }catch(e){return fail(res,e);}});
    // A reply belongs to the round we delivered and the same seller. It no longer needs a route checked in the last 24
    // hours: sellers answer days later, and the route check only guards new sends (2026-11-30).
    router.post('/inquiries/:id/seller-reply', async (req,res)=>{try{
        // giftDecision GIVE: the giver agrees to give the gift, and the round's draw happens now (giftRound.ts).
        const b=object(req.body); exact(b,['requestId','leadId','sourceUrl','routeHash','reservationId','text','receiptRef','receivedAt','giftDecision']);
        if(b.giftDecision!==undefined&&b.giftDecision!=='GIVE')throw new LeadError('BOUND_SAFE_SELLER_REPLY_REQUIRED');
        if (!isListingId(req.params.id)||!isListingId(b.requestId)||!isListingId(b.leadId)||!isListingId(b.reservationId)||!ref(b.receiptRef)||typeof b.text!=='string'||!b.text.trim()||b.text.length>1500||privateContactField({title:b.text})||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(b.text)) throw new LeadError('BOUND_SAFE_SELLER_REPLY_REQUIRED');
        const at=date(b.receivedAt); if(at>new Date()||Date.now()-at.getTime()>48*3600000)throw new LeadError('RECENT_REPLY_REQUIRED');
        const result=await prisma.$transaction(async tx=>{
            // A reply to a gift round is recorded on the round's first room and reaches every room in it.
            const asked=await tx.sourceLeadInquiry.findUniqueOrThrow({where:{id:String(req.params.id)}}),first=await tx.sourceLeadInquiry.findUniqueOrThrow({where:{id:giftReplyRoom(asked)}});
            await tx.$executeRaw`SELECT id FROM "ExternalSourceLead" WHERE id=${first.leadId} FOR UPDATE`;
            await tx.$executeRaw`SELECT id FROM "SourceLeadInquiry" WHERE id=${first.id} FOR UPDATE`;
            const r=await tx.sourceLeadInquiry.findUniqueOrThrow({where:{id:first.id},include:{lead:true}}),events=r.events as unknown as LeadEvent[];
            const old=events.find(e=>e.requestId===b.requestId),boundHash=digest(b);
            if(old){if(old.action!=='SELLER_REPLY'||old.payloadHash!==boundHash)throw new LeadError('REQUEST_CONFLICT');return dto(r,r.lead,true);}
            const delivery=findDeliveredRound(r.delivery,b.reservationId),receipt=delivery?.receipt;
            if(!delivery)throw new LeadError('VERIFIED_REPLY_BINDING_REQUIRED');
            const sameSeller=delivery.reservation?.sellerBindingHash?delivery.reservation.sellerBindingHash===sellerBindingHash(r.lead.sellerRoute):digest(r.lead.sellerRoute)===b.routeHash;
            if(r.leadId!==b.leadId||r.lead.canonicalUrl!==b.sourceUrl||!receipt||receipt.leadId!==b.leadId||receipt.sourceUrl!==b.sourceUrl||receipt.reservationId!==b.reservationId||receipt.routeHash!==b.routeHash||!sameSeller||at<date(receipt.sentAt))throw new LeadError('VERIFIED_REPLY_BINDING_REQUIRED');
            if(events.length>=200)throw new LeadError('INQUIRY_LIMIT');
            const reply={requestId:b.requestId,action:'SELLER_REPLY',text:b.text,at:at.toISOString(),payloadHash:boundHash,receiptRef:b.receiptRef,reservationId:b.reservationId};
            await tx.sourceLeadInquiry.update({where:{id:r.id},data:{replySequence:{increment:1},events:[...events,reply] as unknown as Prisma.InputJsonValue}});
            await queuePush(tx,r.buyerUserId,'source-reply.'+r.id+'.'+b.requestId,'SOURCE_REPLY',{inquiryId:r.id});
            const draw=await giftReplied(tx,r.id,reply,b.giftDecision==='GIVE');
            const saved=await tx.sourceLeadInquiry.findUniqueOrThrow({where:{id:r.id}});
            return {...dto(saved,r.lead,true),...(draw?{giftDraw:{entrants:draw.entrants.length,drawnAt:draw.drawnAt}}:{})};
        });return res.json(result);
    }catch(e){return fail(res,e);}});
    return router;
}
export function createSourceLeadRoutes() {
    const router = Router();
    router.use(...sourceLeadLimits());
    router.use((_q, r, n) => { r.set('Cache-Control', 'no-store'); n(); });
    router.get('/', async (req, res) => {
        try {
            if (!enabled())
                return res.json({ items: [], nextCursor: null, enabled: false });
            if (Object.keys(req.query).some(k => !['q', 'bbox', 'cursor', 'presentation', 'photos', 'approximate', 'unlocated'].includes(k)))
                throw new LeadError('INVALID_QUERY');
            if (req.query.presentation !== undefined && req.query.presentation !== '1') throw new LeadError('INVALID_PRESENTATION');
            if(req.query.photos!==undefined&&(req.query.photos!=='2'||req.query.presentation!=='1'))throw new LeadError('INVALID_PHOTOS_VERSION');
            if(req.query.approximate!==undefined&&req.query.approximate!=='1')throw new LeadError('INVALID_APPROXIMATE_MODE');
            // Opt-in: records without any region bypass the map box; older clients never receive them.
            const unlocated=req.query.unlocated==='1';if(req.query.unlocated!==undefined&&!unlocated)throw new LeadError('INVALID_UNLOCATED_MODE');
            const q = String(req.query.q ?? '');
            if (q.length > 80)
                throw new LeadError('INVALID_QUERY');
            const cursor = req.query.cursor ? String(req.query.cursor) : null;
            if (cursor && !isListingId(cursor))
                throw new LeadError('INVALID_CURSOR');
            let box: number[] | null = null;
            if (req.query.bbox) {
                box = String(req.query.bbox).split(',').map(Number);
                if (box.length !== 4 || box.some(v => !Number.isFinite(v)) || box[0] < 117 || box[2] > 123.8 || box[1] < 20 || box[3] > 26.6 || box[0] >= box[2] || box[1] >= box[3])
                    throw new LeadError('INVALID_BOUNDS');
            }
            const { items, nextCursor } = await publicLeadList({ q, box, cursor, unlocated, approximate: req.query.approximate === '1', presentation: req.query.presentation === '1', photos: req.query.photos === '2' });
            // The browser asks for the thumbnails in view one round trip after this reply; have them in memory by then.
            if (req.query.presentation === '1') void warmThumbnails(items.map(item => (item as { media?: { thumbnailUrl: string }[] }).media?.[0]?.thumbnailUrl));
            return res.json({ items, nextCursor, enabled: true });
        }
        catch (e) {
            return fail(res, e);
        }
    });
    // Whole-site public references, including approximate and contact-only locations.
    // Never count private/pending rows or infer confirmed stock from publication.
    router.get('/summary', async (req, res) => {
        try {
            if (Object.keys(req.query).length) throw new LeadError('INVALID_QUERY');
            const now = new Date();
            if (!enabled()) return res.json({ count: 0, enabled: false });
            if (await catalogReady(now)) return res.json({ count: await catalogSourceCount(now, true), enabled: true });
            const rows = await prisma.externalSourceLead.findMany({ where: { status: 'PUBLISHED' } });
            return res.json({ count: rows.filter(row => leadCurrent(row, now)).length, enabled: true });
        } catch (e) { return fail(res, e); }
    });
    // The places the source map draws, in one answer: every public reference that has a place (approximate
    // places included), grouped by that place. The list itself stays paged at GET /.
    router.get('/map', async (req, res) => {
        try {
            if (Object.keys(req.query).length) throw new LeadError('INVALID_QUERY');
            const now = new Date();
            if (!enabled()) return res.json({ total: 0, points: [], enabled: false });
            return res.json({ ...(await catalogReady(now) ? await catalogSourceMap(now, true) : await scanSourceMap(now)), enabled: true });
        } catch (e) { return fail(res, e); }
    });
    router.get('/coordinate-layer', async (_req, res) => { try {
        if (!enabled())
            return res.json({ items: [], enabled: false });
        const rows = await prisma.externalSourceLead.findMany({ where: { status: 'PUBLISHED' } });
        const values = new Map();
        for (const r of rows) {
            if (!leadCurrent(r))
                continue;
            const e = object(r.evidence);
            if (!e.coordinateNodeVersion)
                continue;
            values.set(e.coordinateSourceUrl, { sourceUrl: e.coordinateSourceUrl, nodeVersion: e.coordinateNodeVersion, latitude: r.latitude, longitude: r.longitude, crs: 'WGS84', accuracyMeters: null, qualityNotes: e.publicFacts?.coordinateQualityNotes ?? [], license: 'ODbL-1.0', attribution: '© OpenStreetMap contributors', attributionUrl: 'https://www.openstreetmap.org/copyright' });
        }
        return res.json({ enabled: true, license: 'ODbL-1.0', licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/', items: [...values.values()] });
    }
    catch (e) {
        return fail(res, e);
    } });
    router.get('/inquiries/mine', authenticateToken, async (req: AuthRequest, res) => { try {
        if (!req.user || Object.keys(req.query).some(k=>k!=='cursor') || (req.query.cursor&&!isListingId(req.query.cursor))) return res.sendStatus(404);
        // Newest activity first, each with its activityAt (it was id order, effectively random, and had no time). The cursor is
        // the last id of the previous page; a cursor no longer in the list ends the list.
        const order=inquiryInboxOrder(await prisma.sourceLeadInquiry.findMany({where:{buyerUserId:req.user.id},select:{id:true,createdAt:true,events:true,delivery:true}}));
        const start=req.query.cursor?order.findIndex(r=>r.id===String(req.query.cursor))+1:0,slice=start>0||!req.query.cursor?order.slice(start,start+26):[];
        const found=new Map((await prisma.sourceLeadInquiry.findMany({where:{buyerUserId:req.user.id,id:{in:slice.slice(0,25).map(r=>r.id)}},include:{lead:true}})).map(r=>[r.id,r]));
        const rows=slice.slice(0,25).flatMap(o=>{const r=found.get(o.id);return r?[{...r,activityAt:o.activityAt}]:[];});
        return res.json({items:rows.map(r=>({id:r.id,leadId:r.leadId,state:r.state,activityAt:r.activityAt.toISOString(),unreadCount:Math.max(0,r.replySequence-r.lastReadReplySequence),context:{id:r.leadId,title:r.lead.title,canonicalUrl:r.lead.canonicalUrl,county:r.lead.county,district:r.lead.district,...(isCountyIllustration(r.lead.evidence)?{locationPrecision:'COUNTY_ILLUSTRATION'}:isContactLocation(r.lead.evidence)?{locationPrecision:'CONTACT_FOR_LOCATION'}:{}),contactRouting:contactRoutingDTO(r.lead),publicFacts:{priceText:object(r.lead.evidence).publicFacts?.priceText??'售價待詢問',currencyStatus:object(r.lead.evidence).publicFacts?.currencyStatus},media:enabled()&&leadCurrent(r.lead)?sourceLeadMediaDTO(r.lead):[],priceText:object(r.lead.evidence).publicFacts?.priceText??'售價待詢問',thumbnailUrl:enabled()&&leadCurrent(r.lead)?sourceLeadMediaDTO(r.lead)[0]?.thumbnailUrl:undefined}})),nextCursor:slice.length>25?slice[24].id:null});
    } catch(e){return fail(res,e);} });
    router.get('/:id/media/:mediaId/:variant', async (req, res) => { try {
        if (!enabled() || !isListingId(req.params.id) || !isListingId(req.params.mediaId) || !['image','thumbnail'].includes(String(req.params.variant))) return res.sendStatus(404);
        const lead = await prisma.externalSourceLead.findUnique({where:{id:String(req.params.id)}});
        if (!lead || !leadCurrent(lead)) return res.sendStatus(404);
        const media = sourceLeadMedia(lead).find(m => m.id === req.params.mediaId);
        if (!media) return res.sendStatus(404);
        const url = req.params.variant === 'image' ? media.imageUrl : media.thumbnailUrl;
        const bytes = await new ListingFlickrStorage().read(url, media.flickrPhotoId);
        // A current lead's photos are public; its thumbnail may stay in the viewer's browser for a short time.
        return res.set({'Content-Type':'image/jpeg','X-Content-Type-Options':'nosniff','Cache-Control':photoCacheControl(String(req.params.variant), true)}).send(bytes);
    } catch { return res.sendStatus(404); } });
    router.get('/:id', async (req, res) => { try {
        if (!enabled() || !isListingId(req.params.id))
            return res.sendStatus(404);
        await refreshScamBlacklist(); // leadDTO 同步讀快取，先預熱
        const l = await prisma.externalSourceLead.findUnique({ where: { id: String(req.params.id) } });
        if (Object.keys(req.query).some(k => !['presentation','photos','approximate','unlocated'].includes(k)) || (req.query.presentation !== undefined && req.query.presentation !== '1')) throw new LeadError('INVALID_PRESENTATION');
        if(req.query.photos!==undefined&&(req.query.photos!=='2'||req.query.presentation!=='1'))throw new LeadError('INVALID_PHOTOS_VERSION');
            if(req.query.approximate!==undefined&&req.query.approximate!=='1')throw new LeadError('INVALID_APPROXIMATE_MODE');
        return l && leadCurrent(l) && (!isCountyIllustration(l.evidence)||req.query.approximate==='1') && (!isContactLocation(l.evidence)||req.query.unlocated==='1') ? res.json(leadDTO(l, req.query.presentation === '1',req.query.photos==='2')) : res.sendStatus(404);
    }
    catch (e) {
        return fail(res, e);
    } });
    // Reading an inquiry must never allocate a receipt or mutate its events.
    router.get('/:id/inquiry', authenticateToken, async (req: AuthRequest, res) => { try {
        if (!req.user || !isListingId(req.params.id)) return res.sendStatus(404);
        const row = await prisma.sourceLeadInquiry.findUnique({
            where: { leadId_buyerUserId: { leadId: String(req.params.id), buyerUserId: req.user.id } },
            include: { lead: true }
        });
        return res.json(row ? dto(row, row.lead, req.query.presentation === '1', req.query.progress === '1', relayLevel(req.query.relay), req.query.gift === '1') : null);
    } catch (e) { return fail(res, e); } });
    // A private receipt proves the original action, including its consent
    // snapshot. Current room state alone is not an action acknowledgement.
    router.get('/:id/inquiry/:roomId/actions/:requestId', authenticateToken, async (req: AuthRequest, res) => { try {
        res.set('Cache-Control', 'private, no-store');
        if (!req.user || ![req.params.id, req.params.roomId, req.params.requestId].every(isListingId) || Object.keys(req.query).some(k=>!['progress','relay','gift'].includes(k)) || req.query.progress!==undefined&&req.query.progress!=='1' || req.query.relay!==undefined&&req.query.relay!=='2'&&req.query.relay!=='3' || req.query.gift!==undefined&&req.query.gift!=='1') return res.sendStatus(404);
        const row = await prisma.sourceLeadInquiry.findFirst({
            where: { id: String(req.params.roomId), leadId: String(req.params.id), buyerUserId: req.user.id }, include: { lead: true }
        });
        if (!row) return res.sendStatus(404);
        const event = (row.events as unknown as LeadEvent[]).find(e => e.requestId === req.params.requestId && ['ASK', 'CONSENT', 'CANCEL', 'REVISE', 'REOPEN'].includes(e.action));
        return res.json(event ? {
            leadId: row.leadId, roomId: row.id,
            operation: { requestId: event.requestId, action: event.action, ...(event.text !== undefined ? { text: event.text } : {}), ...(event.consent !== undefined ? { consent: event.consent } : {}), ...(event.payloadHash !== undefined ? { transferHash: event.payloadHash } : {}) },
            room: dto(row, row.lead, true, req.query.progress === '1', relayLevel(req.query.relay), req.query.gift === '1')
        } : null);
    } catch (e) { return fail(res, e); } });
    router.post('/:id/inquiry', authenticateToken, async (req: AuthRequest, res) => { try {
        if (!req.user || !isListingId(req.params.id))
            return res.sendStatus(404);
        if (req.body && Object.keys(req.body).length)
            throw new LeadError('INVALID_INPUT');
        const r = await prisma.$transaction(async (tx) => { await tx.$executeRaw `SELECT pg_advisory_xact_lock(${7300000000 + req.user!.id}::bigint)`; await tx.$executeRaw `SELECT id FROM "ExternalSourceLead" WHERE id=${req.params.id} FOR UPDATE`; const l = await tx.externalSourceLead.findUniqueOrThrow({ where: { id: String(req.params.id) } }); const old = await tx.sourceLeadInquiry.findUnique({ where: { leadId_buyerUserId: { leadId: l.id, buyerUserId: req.user!.id } } }); if (old)
            return dto(old, l, req.query.presentation === '1', req.query.progress === '1', relayLevel(req.query.relay), req.query.gift === '1'); if (!enabled() || !leadCurrent(l))
            throw new LeadError('LEAD_UNAVAILABLE'); return dto(await tx.sourceLeadInquiry.create({ data: { leadId: l.id, buyerUserId: req.user!.id, leadContentHash: l.contentHash } }), l, req.query.presentation === '1', req.query.progress === '1', relayLevel(req.query.relay), req.query.gift === '1'); });
        return res.json(r);
    }
    catch (e) {
        return fail(res, e);
    } });
    router.post('/:id/inquiry/:roomId/actions', authenticateToken, async (req: AuthRequest, res) => {
        try {
            const b = object(req.body);
            exact(b, ['requestId', 'action', 'text', 'consent', 'transferHash']);
            if (!isListingId(b.requestId) || !['ASK', 'CONSENT', 'CANCEL', 'REVISE', 'REOPEN'].includes(b.action) || !isListingId(req.params.id) || !isListingId(req.params.roomId))
                throw new LeadError('INVALID_ACTION');
            const questionAction = ['ASK', 'REVISE', 'REOPEN'].includes(b.action);
            if (questionAction ? (typeof b.text !== 'string' || !b.text.trim() || b.text.length > 1500 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(b.text) || !((b.action === 'ASK' && b.consent === undefined && b.transferHash === undefined) || (b.consent === true && typeof b.transferHash === 'string'))) : (b.text !== undefined || (b.action === 'CONSENT' ? (b.consent !== true || typeof b.transferHash !== 'string') : b.consent !== undefined || b.transferHash !== undefined)))
                throw new LeadError('EXPLICIT_SCOPED_CONSENT_REQUIRED');
            // Withdrawal and original-operation replay remain available even
            // when a store is unavailable. Refresh only a potentially new round.
            if (['ASK','CONSENT','REOPEN','REVISE'].includes(b.action)) {
                const prior = await prisma.sourceLeadInquiry.findFirst({where:{id:String(req.params.roomId),leadId:String(req.params.id),buyerUserId:req.user!.id},select:{events:true,state:true}});
                if (prior && (b.action!=='REVISE'||prior.state==='INQUIRY') && !(prior.events as unknown as LeadEvent[]).some(event=>event.requestId===b.requestId)) await refreshBilling(req.user!.id);
            }
            const r = await prisma.$transaction(async (tx) => {
                await listingCreationGate(tx, req, req.user!.id);
                await tx.$executeRaw `SELECT id FROM "ExternalSourceLead" WHERE id=${req.params.id} FOR UPDATE`;
                await tx.$executeRaw `SELECT id FROM "SourceLeadInquiry" WHERE id=${req.params.roomId} FOR UPDATE`;
                const room = await tx.sourceLeadInquiry.findFirst({ where: { id: String(req.params.roomId), leadId: String(req.params.id), buyerUserId: req.user!.id }, include: { lead: true } });
                if (!room)
                    throw new LeadError('ROOM_NOT_FOUND');
                const events = room.events as unknown as LeadEvent[], old = events.find(e => e.requestId === b.requestId);
                if (old) {
                    if (old.action !== b.action || old.text !== b.text || old.consent !== b.consent || old.payloadHash !== b.transferHash)
                        throw new LeadError('REQUEST_CONFLICT');
                    return dto(room, room.lead, req.query.presentation === '1', req.query.progress === '1', relayLevel(req.query.relay), req.query.gift === '1');
                }
                if (b.action !== 'CANCEL' && (!enabled() || !leadCurrent(room.lead) || room.leadContentHash !== room.lead.contentHash))
                    throw new LeadError('LEAD_UNAVAILABLE');
                const reopening = b.action === 'REOPEN', revising = b.action === 'REVISE';
                if (reopening ? room.state !== 'CANCELLED' : ['CANCELLED', 'CANCEL_REQUESTED', 'DELIVERY_REQUIRES_REVIEW'].includes(room.state))
                    throw new LeadError('INQUIRY_CLOSED');
                if (revising && (!['INQUIRY', 'WAITING_ROUTE'].includes(room.state) || object(room.delivery ?? {}).reservation))
                    throw new LeadError('CONSENT_CONTENT_FROZEN');
                if (events.length >= 199 && b.action !== 'CANCEL')
                    throw new LeadError('INQUIRY_LIMIT');
                let state = room.state, consentHash = room.consentHash;
                const followup=b.action==='ASK'&&room.state==='DELIVERED';
                if(followup&&b.consent!==true)throw new LeadError('EXPLICIT_SCOPED_CONSENT_REQUIRED');
                const followupDelivery=reopening?reopenInquiryDelivery(room.delivery,events):followup?beginInquiryFollowup(room.delivery,events):null;
                if (b.action === 'ASK' && state !== 'INQUIRY' && !followup)
                    throw new LeadError('CONSENT_CONTENT_FROZEN');
                if (questionAction && b.consent === true) {
                    if (b.transferHash !== digest(transferSnapshot(room.lead,events))) throw new LeadError('CONSENT_SNAPSHOT_MISMATCH');
                    const nextQuestions=[...events,{requestId:b.requestId,action:b.action,text:b.text,at:new Date().toISOString()}];
                    const snapshot=transferSnapshot(room.lead,nextQuestions);
                    if (snapshot.questions.some(e=>privateContactField({title:e.text??''}))) throw new LeadError('PRIVATE_CONTACT_NOT_FORWARDED');
                    consentHash=digest(snapshot); state='WAITING_ROUTE';
                }
                if (b.action === 'CONSENT') {
                    const snapshot = transferSnapshot(room.lead, events);
                    if (state !== 'INQUIRY' || !snapshot.questions.length || b.transferHash !== digest(snapshot))
                        throw new LeadError('CONSENT_SNAPSHOT_MISMATCH');
                    state = 'WAITING_ROUTE';
                    consentHash = b.transferHash;
                }
                if (b.action === 'CANCEL') {
                    state = room.state === 'TRANSFER_RESERVED' ? 'CANCEL_REQUESTED' : 'CANCELLED';
                    consentHash = null;
                }
                // Revising a queued, not-yet-delivered request stays in its
                // original round. New consent/follow-up/reopen consumes once.
                const newRound = state === 'WAITING_ROUTE' && room.state !== 'WAITING_ROUTE' &&
                    ['CONSENT','ASK','REOPEN','REVISE'].includes(b.action);
                // Asking about a gift uses no inquiry allowance (Hank 2026-11-30): one comment asks for everyone (giftRound.ts).
                if (newRound && !leadIsGift(room.lead)) await reserveInquiry(tx, req.user!.id, await verifiedPremium(tx, req.user!.id));
                const event = { requestId: b.requestId, action: b.action, at: new Date().toISOString(), ...(b.text !== undefined ? { text: b.text } : {}), ...(questionAction && b.consent === true ? {consent:true,payloadHash:b.transferHash}:{}), ...(b.action === 'CONSENT' ? { consent: true, questionIds: transferSnapshot(room.lead,events).questions.map(e => e.requestId), payloadHash: b.transferHash } : {}) };
                const saved = await tx.sourceLeadInquiry.update({ where: { id: room.id }, data: { state, consentHash, ...(followupDelivery?{delivery:followupDelivery}:{}), ...(b.action === 'CANCEL' && room.delivery ? { delivery: { ...object(room.delivery), cancelRequestedAt: new Date().toISOString() } } : {}), events: [...events, event] as unknown as Prisma.InputJsonValue } });
                return dto(saved, room.lead, req.query.presentation === '1', req.query.progress === '1', relayLevel(req.query.relay), req.query.gift === '1');
            });
            return res.json(r);
        }
        catch (e) {
            return fail(res, e);
        }
    });
    return router;
}
