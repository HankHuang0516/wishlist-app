import express from 'express';
import request from 'supertest';
import {createServer,Server} from 'http';
import {randomUUID} from 'crypto';
import prisma from '../../lib/prisma';
import {createSourceLeadAdmin,createSourceLeadRoutes} from '../../routes/sourceLeadRoutes';
import {parseLead} from '../../lib/sourceLeadRules';
import {WISHLIST_PAGE_ID} from '../../lib/sourcePublicComment';
import {platformRelayIdentity} from '../../lib/sourcePlatformRelay';
const run=process.env.TEST_DATABASE_URL?describe:describe.skip;
// Hank 2026-11-30: questions about items from 露天, Dcard, 旋轉拍賣 and 蝦皮 go out from our account on that platform.
run('platform relay: 露天, Dcard, 旋轉拍賣 and 蝦皮 (isolated DB)',()=>{
 const admin='synthetic-platform-relay-admin',key=randomUUID(),leads:string[]=[];
 let user:number,server:Server,verified=false,serial=0;
 const flag=process.env.SOURCE_LEADS_PUBLIC_ENABLED;
 beforeAll(async()=>{
  require('../../../../scripts/assert-test-database.cjs').assertTestDatabase(process.env.DATABASE_URL);verified=true;process.env.SOURCE_LEADS_PUBLIC_ENABLED='1';
  user=(await prisma.user.create({data:{phoneNumber:'synthetic-platform-relay-'+randomUUID(),password:'unused',apiKey:key}})).id;
  const app=express();app.use(express.json());app.use('/leads',createSourceLeadRoutes());app.use('/admin',(_q,r,n)=>{r.locals.verifiedAdminRequest=true;n();},createSourceLeadAdmin(()=>admin));server=createServer(app);
  await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 });
 beforeEach(async()=>{await prisma.user.update({where:{id:user},data:{inquiryWeekStart:null,inquiryFreeUsed:0}});});
 afterAll(async()=>{
  if(server?.listening)await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));
  if(!verified)return;
  await prisma.sourceLeadInquiry.deleteMany({where:{buyerUserId:user}});await prisma.externalSourceLead.deleteMany({where:{id:{in:leads}}});await prisma.user.deleteMany({where:{id:user}});
  if(flag===undefined)delete process.env.SOURCE_LEADS_PUBLIC_ENABLED;else process.env.SOURCE_LEADS_PUBLIC_ENABLED=flag;
  await prisma.$disconnect();
 });
 const http=()=>request(server),post=(url:string,body:any)=>http().post(url).set('x-admin-key',admin).send(body);
 const urlFor={RUTEN:()=>'https://www.ruten.com.tw/item/'+(Date.now()*10+(++serial))+'/',DCARD:()=>'https://www.dcard.tw/f/synthetic_secondhand/p/'+(Date.now()*10+(++serial)),CAROUSELL:()=>'https://tw.carousell.com/p/synthetic-'+(Date.now()*10+(++serial))+'/',SHOPEE:()=>'https://shopee.tw/synthetic-i.123.'+(Date.now()*10+(++serial)),THREADS:()=>'https://www.threads.com/@synthetic.seller/post/Syn'+(Date.now()*10+(++serial)).toString(36)};
 async function fixture(platform:keyof typeof urlFor,question='合成買家問雙北可以面交嗎'){
  const canonicalUrl=urlFor[platform](),archiveItemId='SYNTHETIC-PLATFORM-'+randomUUID();
  const facts={archiveItemId,libraryFileId:'libfile_'+'b'.repeat(32),archiveVersion:3,archiveSha256:'b'.repeat(64),title:'來源線索：合成測試除濕機',summary:'隔離測試來源，非真實交易。',canonicalUrl,county:'臺南市',district:'永康區',publicPlaceName:'合成公開面交點',publicAddress:'臺南市永康區合成路123號',latitude:23,longitude:120.236,postedEarliestAt:new Date(Date.now()-86400000).toISOString(),postedLatestAt:new Date(Date.now()-86400000).toISOString(),checkedAt:new Date().toISOString(),evidence:{sourceUrl:canonicalUrl,sourcePublic:true,publicSourceRef:'self:synthetic-public',dateRef:'self:synthetic-date',locationRef:'self:synthetic-location',coordinateRef:'self:synthetic-coordinate',locationSourceUrl:'https://public.example.invalid/place/qa',coordinateSourceUrl:'https://public.example.invalid/map/qa',publicPlace:true,locationType:'PUBLIC_MEETING_POINT',sourceMeetingPointConfirmed:true,independentlyReviewed:true,selfWrittenSummary:true,noCopiedTextOrImages:true,noPrivateData:true,reviewRef:'self:synthetic-review'}};
  const lead=await prisma.externalSourceLead.create({data:parseLead(facts)});leads.push(lead.id);
  const opened=await http().post('/leads/'+lead.id+'/inquiry').set('x-api-key',key).send({});expect(opened.status).toBe(200);
  const rid=opened.body.id,ask=await http().post('/leads/'+lead.id+'/inquiry/'+rid+'/actions?presentation=1').set('x-api-key',key).send({requestId:randomUUID(),action:'ASK',text:question,consent:true,transferHash:opened.body.transferHash});expect(ask.body).toMatchObject({state:'WAITING_ROUTE'});
  const p=platformRelayIdentity().find(x=>x.platform===platform)!;
  const route={leadId:lead.id,contentHash:lead.contentHash,sourceUrl:lead.canonicalUrl,channel:p.channel,publicRouteUrl:lead.canonicalUrl,identityEvidenceRef:'self:synthetic-author',routeEvidenceRef:'self:synthetic-route',confirmOriginalSeller:true,routeKind:p.routeKind,actingAccountRef:p.accountRefPrefix+'synthetic'};
  return {lead,rid,route};
 }
 test('relay-identity lists the platforms with their channel, kind and limit',async()=>{
  const r=await http().get('/admin/relay-identity').set('x-admin-key',admin);expect(r.status).toBe(200);
  expect(r.body.platforms.map((p:any)=>[p.platform,p.channel,p.routeKind])).toEqual([['RUTEN','RUTEN_UI','PUBLIC_QUESTION'],['DCARD','DCARD_UI','PUBLIC_COMMENT'],['CAROUSELL','CAROUSELL_UI','PLATFORM_CHAT'],['SHOPEE','SHOPEE_UI','PLATFORM_CHAT'],['THREADS','THREADS_UI','PUBLIC_COMMENT']]);
  expect(r.body.preferredPageId).toBe(WISHLIST_PAGE_ID);
 });
 test('露天: route, server-written question, delivery, and the buyer room still opens in an installed app',async()=>{
  const f=await fixture('RUTEN');
  for(const patch of [{actingAccountRef:'dcard:synthetic'},{actingPageId:WISHLIST_PAGE_ID},{routeKind:'PUBLIC_COMMENT'},{channel:'FACEBOOK_UI'},{publicRouteUrl:'https://www.ruten.com.tw/item/1/'}])expect((await post('/admin/'+f.lead.id+'/seller-route',{...f.route,...patch})).status).toBe(409);
  expect((await post('/admin/'+f.lead.id+'/seller-route',f.route)).status).toBe(200);
  const prepared=await post('/admin/inquiries/'+f.rid+'/prepare-transfer',{requestId:randomUUID()});expect(prepared.status).toBe(200);
  expect(prepared.body).not.toHaveProperty('publicComment');
  expect(prepared.body.platformMessage).toMatchObject({platform:'RUTEN',channel:'RUTEN_UI',routeKind:'PUBLIC_QUESTION',actingAccountRef:'ruten:synthetic',postUrl:f.lead.canonicalUrl,buyerTextIncluded:true,maxChars:250});
  expect(prepared.body.platformMessage.text).toBe('您好，請問「合成測試除濕機」還在嗎？有買家想問：「合成買家問雙北可以面交嗎」謝謝。');
  const pre=await http().get('/admin/inquiries/'+f.rid+'/transfer-preflight').set('x-admin-key',admin);expect(pre.status).toBe(200);expect(pre.body.platformMessage).toEqual(prepared.body.platformMessage);
  const v=prepared.body.reservation;expect(v.channel).toBe('RUTEN_UI');
  const receipt={requestId:randomUUID(),reservationId:v.id,payloadHash:v.payloadHash,routeHash:v.routeHash,leadId:f.lead.id,sourceUrl:f.lead.canonicalUrl,channel:'RUTEN_UI',receiptRef:'self:synthetic-not-real-send',sentAt:new Date().toISOString(),outcome:'CONFIRMED_SENT'};
  expect((await post('/admin/inquiries/'+f.rid+'/delivery',receipt)).body.state).toBe('DELIVERED');
  const legacy=await http().get('/leads/'+f.lead.id+'/inquiry?presentation=1&progress=1').set('x-api-key',key);expect(legacy.body.delivery.channel).toBe('FACEBOOK_UI');
  const aware=await http().get('/leads/'+f.lead.id+'/inquiry?presentation=1&progress=1&relay=2').set('x-api-key',key);expect(aware.body.delivery.channel).toBe('RUTEN_UI');
  // A seller who answers two days later is still heard: a reply needs the delivered round and the same seller, not a fresh route.
  const lead=await prisma.externalSourceLead.findUniqueOrThrow({where:{id:f.lead.id}});
  await prisma.externalSourceLead.update({where:{id:f.lead.id},data:{sellerRoute:{...(lead.sellerRoute as any),verifiedAt:new Date(Date.now()-2*86400000).toISOString()}}});
  const reply={requestId:randomUUID(),leadId:f.lead.id,sourceUrl:f.lead.canonicalUrl,routeHash:v.routeHash,reservationId:v.id,text:'還在，可以面交',receiptRef:'self:synthetic-reply',receivedAt:new Date().toISOString()};
  const replied=await post('/admin/inquiries/'+f.rid+'/seller-reply',reply);expect(replied.status).toBe(200);expect(replied.body.events.some((e:any)=>e.action==='SELLER_REPLY'&&e.text==='還在，可以面交')).toBe(true);
  const receiptRead=await http().get('/leads/'+f.lead.id+'/inquiry/'+f.rid+'/actions/'+randomUUID()+'?progress=1&relay=2').set('x-api-key',key);expect(receiptRead.status).toBe(200);
  expect((await http().get('/leads/'+f.lead.id+'/inquiry/'+f.rid+'/actions/'+randomUUID()+'?relay=4').set('x-api-key',key)).status).toBe(404);
 });
 test('Threads: a public reply under the post; relay=2 clients get the Facebook name for it, relay=3 clients the real one',async()=>{
  const f=await fixture('THREADS');
  expect((await post('/admin/'+f.lead.id+'/seller-route',{...f.route,actingAccountRef:'dcard:synthetic'})).status).toBe(409);
  expect((await post('/admin/'+f.lead.id+'/seller-route',f.route)).status).toBe(200);
  const prepared=await post('/admin/inquiries/'+f.rid+'/prepare-transfer',{requestId:randomUUID()});expect(prepared.status).toBe(200);
  expect(prepared.body.platformMessage).toMatchObject({platform:'THREADS',channel:'THREADS_UI',routeKind:'PUBLIC_COMMENT',actingAccountRef:'threads:synthetic',postUrl:f.lead.canonicalUrl,buyerTextIncluded:true,maxChars:500});
  const v=prepared.body.reservation;
  const receipt={requestId:randomUUID(),reservationId:v.id,payloadHash:v.payloadHash,routeHash:v.routeHash,leadId:f.lead.id,sourceUrl:f.lead.canonicalUrl,channel:'THREADS_UI',receiptRef:'self:synthetic-not-real-send',sentAt:new Date().toISOString(),outcome:'CONFIRMED_SENT'};
  expect((await post('/admin/inquiries/'+f.rid+'/delivery',receipt)).body.state).toBe('DELIVERED');
  const read=async(q:string)=>(await http().get('/leads/'+f.lead.id+'/inquiry?presentation=1&progress=1'+q).set('x-api-key',key)).body.delivery.channel;
  expect([await read(''),await read('&relay=2'),await read('&relay=3')]).toEqual(['FACEBOOK_UI','FACEBOOK_UI','THREADS_UI']);
  expect((await http().get('/leads/'+f.lead.id+'/inquiry/'+f.rid+'/actions/'+randomUUID()+'?progress=1&relay=3').set('x-api-key',key)).status).toBe(200);
 });
 test('a platform that refuses the question stops further sends; the buyer sees review, never a Facebook rejection',async()=>{
  const f=await fixture('SHOPEE');expect((await post('/admin/'+f.lead.id+'/seller-route',f.route)).status).toBe(200);
  const prepared=await post('/admin/inquiries/'+f.rid+'/prepare-transfer',{requestId:randomUUID()});expect(prepared.body.platformMessage.channel).toBe('SHOPEE_UI');const v=prepared.body.reservation;
  const issue={requestId:randomUUID(),reservationId:v.id,leadId:f.lead.id,sourceUrl:f.lead.canonicalUrl,actingAccountRef:'shopee:synthetic',checkedAt:new Date().toISOString(),code:'PLATFORM_MESSAGE_REJECTED'},path='/admin/inquiries/'+f.rid+'/transfer-issue';
  for(const patch of [{actingAccountRef:'shopee:other'},{actingPageId:WISHLIST_PAGE_ID},{code:'FACEBOOK_COMMENT_PENDING_REVIEW'},{commentId:'abc'}])expect((await post(path,{...issue,...patch})).status).toBe(409);
  const r=await post(path,issue);expect(r.status).toBe(200);expect(r.body).toMatchObject({state:'DELIVERY_REQUIRES_REVIEW',delivered:false});expect(r.body).not.toHaveProperty('transferIssue');
  expect((await post(path,issue)).status).toBe(200);
  const buyer=await http().get('/leads/'+f.lead.id+'/inquiry?presentation=1&progress=1').set('x-api-key',key);expect(buyer.body.state).toBe('DELIVERY_REQUIRES_REVIEW');expect(buyer.body).not.toHaveProperty('transferIssue');
  expect((await post('/admin/inquiries/'+f.rid+'/prepare-transfer',{requestId:randomUUID()})).status).toBe(409);
 });
 test('Dcard and 旋轉拍賣 bind their own kind; a Facebook page route on a platform item is refused',async()=>{
  const d=await fixture('DCARD');expect((await post('/admin/'+d.lead.id+'/seller-route',d.route)).status).toBe(200);
  const dp=await post('/admin/inquiries/'+d.rid+'/prepare-transfer',{requestId:randomUUID()});expect(dp.body).toMatchObject({platformMessage:{routeKind:'PUBLIC_COMMENT',channel:'DCARD_UI'}});
  const c=await fixture('CAROUSELL');expect((await post('/admin/'+c.lead.id+'/seller-route',{...c.route,routeKind:'PUBLIC_COMMENT'})).status).toBe(409);expect((await post('/admin/'+c.lead.id+'/seller-route',c.route)).status).toBe(200);
  expect((await post('/admin/inquiries/'+c.rid+'/prepare-transfer',{requestId:randomUUID()})).body.platformMessage).toMatchObject({routeKind:'PLATFORM_CHAT',channel:'CAROUSELL_UI'});
  const fb=await fixture('RUTEN');expect((await post('/admin/'+fb.lead.id+'/seller-route',{...fb.route,channel:'FACEBOOK_UI',routeKind:'PUBLIC_COMMENT',actingAccountRef:undefined,actingPageId:WISHLIST_PAGE_ID})).status).toBe(409);
 });
});
