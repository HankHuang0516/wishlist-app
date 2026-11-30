import express from 'express';
import request from 'supertest';
import {createServer,Server} from 'http';
import {randomUUID} from 'crypto';
import prisma from '../../lib/prisma';
import {createSourceLeadAdmin,createSourceLeadRoutes} from '../../routes/sourceLeadRoutes';
import {digest,parseLead} from '../../lib/sourceLeadRules';
import {RELAY_PAGE_ID,WISHLIST_PAGE_ID,relayIdentity} from '../../lib/sourcePublicComment';
import {platformRelayIdentity} from '../../lib/sourcePlatformRelay';
const run=process.env.TEST_DATABASE_URL?describe:describe.skip;
run('relay identity and rejected-send progress (isolated DB)',()=>{
 const admin='synthetic-relay-admin',key=randomUUID(),other=randomUUID(),leads:string[]=[];
 let user:number,otherUser:number,server:Server,verified=false,serial=0;
 const flag=process.env.SOURCE_LEADS_PUBLIC_ENABLED;
 beforeAll(async()=>{
  require('../../../../scripts/assert-test-database.cjs').assertTestDatabase(process.env.DATABASE_URL);verified=true;process.env.SOURCE_LEADS_PUBLIC_ENABLED='1';
  user=(await prisma.user.create({data:{phoneNumber:'synthetic-relay-'+randomUUID(),password:'unused',apiKey:key}})).id;
  otherUser=(await prisma.user.create({data:{phoneNumber:'synthetic-relay-other-'+randomUUID(),password:'unused',apiKey:other}})).id;
  const app=express();app.use(express.json());app.use('/leads',createSourceLeadRoutes());app.use('/admin',(_q,r,n)=>{r.locals.verifiedAdminRequest=true;n();},createSourceLeadAdmin(()=>admin)); /* admitted as adminRequestBudget does in production, so the suite is not held by the 30/min per-IP burst cap */server=createServer(app);
  await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 });
 beforeEach(async()=>{await prisma.user.updateMany({where:{id:{in:[user,otherUser]}},data:{inquiryWeekStart:null,inquiryFreeUsed:0}});});
 afterAll(async()=>{
  if(server?.listening)await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));
  if(!verified)return;
  await prisma.sourceLeadInquiry.deleteMany({where:{buyerUserId:{in:[user,otherUser]}}});await prisma.externalSourceLead.deleteMany({where:{id:{in:leads}}});await prisma.user.deleteMany({where:{id:{in:[user,otherUser]}}});
  if(flag===undefined)delete process.env.SOURCE_LEADS_PUBLIC_ENABLED;else process.env.SOURCE_LEADS_PUBLIC_ENABLED=flag;
  await prisma.$disconnect();
 });
 const http=()=>request(server),post=(url:string,body:any)=>http().post(url).set('x-admin-key',admin).send(body);
 async function fixture(question='私人合成買家問1000元可否購買'){
  const canonicalUrl='https://www.facebook.com/groups/123456789/posts/'+Date.now()+(++serial),archiveItemId='SYNTHETIC-RELAY-'+randomUUID();
  const facts={archiveItemId,libraryFileId:'libfile_'+'a'.repeat(32),archiveVersion:3,archiveSha256:'a'.repeat(64),title:'來源線索：合成測試樹屋',summary:'隔離測試來源，非真實交易。',canonicalUrl,county:'臺南市',district:'永康區',publicPlaceName:'合成公開面交點',publicAddress:'臺南市永康區合成路123號',latitude:23,longitude:120.236,postedEarliestAt:new Date(Date.now()-86400000).toISOString(),postedLatestAt:new Date(Date.now()-86400000).toISOString(),checkedAt:new Date().toISOString(),evidence:{sourceUrl:canonicalUrl,sourcePublic:true,publicSourceRef:'self:synthetic-public',dateRef:'self:synthetic-date',locationRef:'self:synthetic-location',coordinateRef:'self:synthetic-coordinate',locationSourceUrl:'https://public.example.invalid/place/qa',coordinateSourceUrl:'https://public.example.invalid/map/qa',publicPlace:true,locationType:'PUBLIC_MEETING_POINT',sourceMeetingPointConfirmed:true,independentlyReviewed:true,selfWrittenSummary:true,noCopiedTextOrImages:true,noPrivateData:true,reviewRef:'self:synthetic-review'}};
  const lead=await prisma.externalSourceLead.create({data:parseLead(facts)});leads.push(lead.id);
  const opened=await http().post('/leads/'+lead.id+'/inquiry').set('x-api-key',key).send({});expect(opened.status).toBe(200);
  const rid=opened.body.id,ask=await http().post('/leads/'+lead.id+'/inquiry/'+rid+'/actions?presentation=1').set('x-api-key',key).send({requestId:randomUUID(),action:'ASK',text:question,consent:true,transferHash:opened.body.transferHash});expect(ask.body).toMatchObject({state:'WAITING_ROUTE'});
  const route={leadId:lead.id,contentHash:lead.contentHash,sourceUrl:lead.canonicalUrl,channel:'FACEBOOK_UI',publicRouteUrl:lead.canonicalUrl,identityEvidenceRef:'self:synthetic-author',routeEvidenceRef:'self:synthetic-route',confirmOriginalSeller:true,routeKind:'PUBLIC_COMMENT',actingPageId:RELAY_PAGE_ID};
  return {lead,rid,route};
 }
 async function prepared(){const f=await fixture();expect((await post('/admin/'+f.lead.id+'/seller-route',f.route)).status).toBe(200);const out=await post('/admin/inquiries/'+f.rid+'/prepare-transfer',{requestId:randomUUID()});expect(out.status).toBe(200);return {...f,prepared:out.body};}
 async function listed(rid:string){let cursor='';for(let page=0;page<200;page++){const r=await http().get('/admin/inquiries'+(cursor?'?cursor='+cursor:'')).set('x-admin-key',admin);expect(r.status).toBe(200);const hit=r.body.items.find((x:any)=>x.id===rid);if(hit)return hit;if(!r.body.nextCursor)break;cursor=r.body.nextCursor;}throw new Error('INQUIRY_NOT_LISTED');}
 const proof=(f:any)=>{const v=f.prepared.reservation;return {requestId:randomUUID(),reservationId:v.id,payloadHash:v.payloadHash,routeHash:v.routeHash,leadId:f.lead.id,sourceUrl:f.lead.canonicalUrl,channel:'FACEBOOK_UI',receiptRef:'self:synthetic-not-real-send',sentAt:new Date().toISOString(),outcome:'CONFIRMED_SENT'};};
 test('identity discovery is admin-only and side-effect free',async()=>{
  expect((await http().get('/admin/relay-identity')).status).toBe(401);
  const before=await prisma.sourceLeadInquiry.count();expect((await http().get('/admin/relay-identity').set('x-admin-key',admin)).body).toEqual({...relayIdentity(),platforms:platformRelayIdentity()});expect(await prisma.sourceLeadInquiry.count()).toBe(before);
 });
 test('both pages bind a route; an unknown identity is refused; the buyer\'s question goes out as written',async()=>{
  const f=await fixture();expect((await post('/admin/'+f.lead.id+'/seller-route',{...f.route,actingPageId:'personal'})).status).toBe(409);
  expect((await post('/admin/'+f.lead.id+'/seller-route',{...f.route,actingPageId:WISHLIST_PAGE_ID})).status).toBe(200);
  const prepared=await post('/admin/inquiries/'+f.rid+'/prepare-transfer',{requestId:randomUUID()});expect(prepared.status).toBe(200);
  expect(prepared.body.publicComment).toMatchObject({actingPageId:WISHLIST_PAGE_ID,actingPageName:'Wishlist.AI',postUrl:f.lead.canonicalUrl,buyerTextIncluded:true});
  expect(prepared.body.publicComment.text).toBe('您好，請問「合成測試樹屋」還在嗎？有買家想問：「私人合成買家問1000元可否購買」謝謝。');
  const pre=await http().get('/admin/inquiries/'+f.rid+'/transfer-preflight').set('x-admin-key',admin);expect(pre.status).toBe(200);expect(pre.body.publicComment).toEqual(prepared.body.publicComment);expect(pre.body.outboundSent).toBe(false);
  const p=proof({...f,prepared:prepared.body});expect((await post('/admin/inquiries/'+f.rid+'/delivery',p)).body.state).toBe('DELIVERED');expect((await post('/admin/inquiries/'+f.rid+'/delivery',p)).status).toBe(200);
  const mine=await listed(f.rid);expect(mine.buyerTest).toBe(false);expect(JSON.stringify(mine)).not.toMatch(/"buyer"|phoneNumber|email/);
 });
 test('a QA account is flagged in the admin list so the schedule never asks for it on its own',async()=>{
  const f=await fixture();await prisma.user.update({where:{id:user},data:{name:'QA 測試賣家（非真實交易）'}});
  try{expect((await listed(f.rid)).buyerTest).toBe(true);}
  finally{await prisma.user.update({where:{id:user},data:{name:null}});}
 });
 test('a question with contact details never reaches a comment: the buyer route refuses it',async()=>{
  const f=await fixture();const opened=await http().post('/leads/'+f.lead.id+'/inquiry').set('x-api-key',other).send({});expect(opened.status).toBe(200);
  const ask=await http().post('/leads/'+f.lead.id+'/inquiry/'+opened.body.id+'/actions?presentation=1').set('x-api-key',other).send({requestId:randomUUID(),action:'ASK',text:'請打給我0912345678',consent:true,transferHash:opened.body.transferHash});
  expect(ask.body.errorCode).toBe('PRIVATE_CONTACT_NOT_FORWARDED');
 });
 test('rejection is buyer progress with the exact source link, never a reply/delivery, and stops further sends',async()=>{
  const f=await prepared(),path='/admin/inquiries/'+f.rid+'/transfer-issue',v=f.prepared.reservation;
  const issue={requestId:randomUUID(),reservationId:v.id,leadId:f.lead.id,sourceUrl:f.lead.canonicalUrl,actingPageId:RELAY_PAGE_ID,commentId:'123456789',checkedAt:new Date().toISOString(),code:'FACEBOOK_COMMENT_REJECTED'};
  for(const patch of [{actingPageId:WISHLIST_PAGE_ID},{sourceUrl:f.lead.canonicalUrl+'7'},{reservationId:randomUUID()}])expect((await post(path,{...issue,...patch})).status).toBe(409);
  const before=await prisma.sourceLeadInquiry.findUniqueOrThrow({where:{id:f.rid}}),r=await post(path,issue);expect(r.status).toBe(200);expect(r.body).toMatchObject({state:'DELIVERY_REQUIRES_REVIEW',delivered:false,delivery:null,transferIssue:{code:issue.code,checkedAt:issue.checkedAt,originalPostUrl:f.lead.canonicalUrl}});expect((await prisma.sourceLeadInquiry.findUniqueOrThrow({where:{id:f.rid}})).events).toEqual(before.events);
  expect((await post(path,issue)).status).toBe(200);expect((await post(path,{...issue,requestId:randomUUID()})).status).toBe(409);
  const buyer=await http().get('/leads/'+f.lead.id+'/inquiry?presentation=1&progress=1').set('x-api-key',key);expect(buyer.body.transferIssue).toEqual(r.body.transferIssue);expect(buyer.body.events.some((e:any)=>e.action==='SELLER_REPLY')).toBe(false);
  expect((await http().get('/leads/'+f.lead.id+'/inquiry?presentation=1&progress=1').set('x-api-key',other)).body).toBeNull();expect((await http().get('/leads/'+f.lead.id+'/inquiry?presentation=1')).status).toBe(401);
  expect((await http().get('/leads/'+f.lead.id+'/inquiry').set('x-api-key',key)).body).not.toHaveProperty('transferIssue');expect((await http().get('/leads/'+f.lead.id+'/inquiry?presentation=1').set('x-api-key',key)).body).not.toHaveProperty('transferIssue');
  expect((await post('/admin/inquiries/'+f.rid+'/prepare-transfer',{requestId:randomUUID()})).status).toBe(409);expect((await post('/admin/inquiries/'+f.rid+'/delivery',proof(f))).body.errorCode).toBe('TRANSFER_ISSUE_REQUIRES_REVIEW');
 });
 test('a rejected or held Wishlist.AI comment sends the same round back once, to be asked as 兩隻小豬',async()=>{
  const f=await fixture();expect((await post('/admin/'+f.lead.id+'/seller-route',{...f.route,actingPageId:WISHLIST_PAGE_ID})).status).toBe(200);
  const first=await post('/admin/inquiries/'+f.rid+'/prepare-transfer',{requestId:randomUUID()});expect(first.status).toBe(200);const v=first.body.reservation,path='/admin/inquiries/'+f.rid+'/transfer-issue';
  const issue={requestId:randomUUID(),reservationId:v.id,leadId:f.lead.id,sourceUrl:f.lead.canonicalUrl,actingPageId:WISHLIST_PAGE_ID,commentId:'555',checkedAt:new Date().toISOString(),code:'FACEBOOK_COMMENT_PENDING_REVIEW'};
  const back=await post(path,issue);expect(back.status).toBe(200);expect(back.body).toMatchObject({state:'WAITING_ROUTE',delivered:false,fallbackPageId:RELAY_PAGE_ID});expect(back.body).not.toHaveProperty('transferIssue');
  expect((await post(path,issue)).status).toBe(200);expect((await post(path,{...issue,commentId:'556'})).status).toBe(409);
  const saved:any=(await prisma.sourceLeadInquiry.findUniqueOrThrow({where:{id:f.rid}})).delivery;expect(saved.fallbackFrom).toBe(WISHLIST_PAGE_ID);expect(saved).not.toHaveProperty('reservation');expect(saved.issueHistory[0].reservation).toEqual(v);
  expect((await post('/admin/inquiries/'+f.rid+'/prepare-transfer',{requestId:randomUUID()})).body.errorCode).toBe('FALLBACK_IDENTITY_REQUIRED');
  expect((await post('/admin/'+f.lead.id+'/seller-route',f.route)).status).toBe(200);
  const second=await post('/admin/inquiries/'+f.rid+'/prepare-transfer',{requestId:randomUUID()});expect(second.status).toBe(200);expect(second.body.publicComment.actingPageId).toBe(RELAY_PAGE_ID);expect(second.body.publicComment.text).toBe(first.body.publicComment.text);
  const v2=second.body.reservation;
  expect((await post(path,{...issue,requestId:randomUUID(),reservationId:v2.id,actingPageId:RELAY_PAGE_ID,commentId:'557'})).status).toBe(409);
  const rejected=await post(path,{...issue,requestId:randomUUID(),reservationId:v2.id,actingPageId:RELAY_PAGE_ID,commentId:'558',checkedAt:new Date().toISOString(),code:'FACEBOOK_COMMENT_REJECTED'});expect(rejected.body).toMatchObject({state:'DELIVERY_REQUIRES_REVIEW'});
 });
 test('a Wishlist.AI rejection after the reservation expired is still recorded once and falls back',async()=>{
  const f=await fixture();expect((await post('/admin/'+f.lead.id+'/seller-route',{...f.route,actingPageId:WISHLIST_PAGE_ID})).status).toBe(200);
  const first=await post('/admin/inquiries/'+f.rid+'/prepare-transfer',{requestId:randomUUID()});expect(first.body).toHaveProperty('reservation');const v=first.body.reservation,reservation={...v,expiresAt:new Date(Date.now()-1000).toISOString()};
  await prisma.sourceLeadInquiry.update({where:{id:f.rid},data:{delivery:{reservation}}});
  const response=await post('/admin/inquiries/'+f.rid+'/transfer-issue',{requestId:randomUUID(),reservationId:v.id,leadId:f.lead.id,sourceUrl:f.lead.canonicalUrl,actingPageId:WISHLIST_PAGE_ID,commentId:'987654321',checkedAt:new Date().toISOString(),code:'FACEBOOK_COMMENT_REJECTED'});expect(response.status).toBe(200);expect(response.body).toMatchObject({delivered:false,state:'WAITING_ROUTE'});
  const saved:any=(await prisma.sourceLeadInquiry.findUniqueOrThrow({where:{id:f.rid}})).delivery;expect(saved.issueHistory[0].reservation).toEqual(reservation);expect(saved).not.toHaveProperty('receipt');
 });
});
