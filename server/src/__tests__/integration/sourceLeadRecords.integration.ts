import {createDiscoveryRoutes} from '../../routes/discoveryRoutes';
import express from 'express';
import {createLoopbackRequest} from './loopbackHttp';
import prisma from '../../lib/prisma';
import {createSourceLeadAdmin,createSourceLeadRoutes} from '../../routes/sourceLeadRoutes';
import {randomUUID} from 'crypto';
describe('same DB record save -> review -> publication (isolated only)',()=>{
 const extraArchiveIds:string[]=[];const admin='synthetic-db-record-admin',prefix='SYNTHETIC-DB-MASTER-';let app:any;const previous=process.env.SOURCE_LEADS_PUBLIC_ENABLED;
 const bridge=express();bridge.use((req,res,next)=>app(req,res,next));const http=createLoopbackRequest(bridge);
 const facts=(id:string)=>({canonicalUrl:'https://www.facebook.com/groups/123456789/posts/'+id,title:'合成DB來源用品',summary:'合成測試來源，不是真實商品。',county:'臺南市',district:'永康區',publicPlaceName:'合成公共面交點',publicAddress:'臺南市永康區合成路123號',latitude:23,longitude:120.236,postedEarliestAt:new Date(Date.now()-86400000).toISOString(),postedLatestAt:new Date(Date.now()-86400000).toISOString(),checkedAt:new Date().toISOString(),evidence:{sourceUrl:'https://www.facebook.com/groups/123456789/posts/'+id,sourcePublic:true,publicSourceRef:'source:synthetic-public',dateRef:'source:synthetic-date',locationRef:'source:synthetic-location',coordinateRef:'source:synthetic-coordinate',locationSourceUrl:'https://public.example.invalid/place/qa',coordinateSourceUrl:'https://public.example.invalid/map/qa',publicPlace:true,locationType:'PUBLIC_MEETING_POINT',sourceMeetingPointConfirmed:true,independentlyReviewed:true,selfWrittenSummary:true,noCopiedTextOrImages:true,noPrivateData:true,reviewRef:'review:synthetic-legacy-review',sourceCheckRef:'source:synthetic-'+id}});
 const post=(path:string,body:any)=>http.post('/admin/records/'+path).set('x-admin-key',admin).send(body);
 const get=(id:string)=>http.get('/admin/records/'+id).set('x-admin-key',admin);
 const save=(id:string,f:any,old?:any,op=randomUUID())=>post('save',{operationId:op,items:[{archiveItemId:id,expectedRevision:old?.recordRevision??0,expectedStateHash:old?.stateHash??null,facts:f}]});
 const publish=(r:any,op=randomUUID())=>post('publish',{operationId:op,confirmSourceReference:true,items:[{id:r.id,expectedRevision:r.recordRevision,expectedStateHash:r.stateHash,pendingHash:r.pendingHash,reviewRef:'review:synthetic-db-publication'}]});
 beforeAll(()=>{require('../../../../scripts/assert-test-database.cjs').assertTestDatabase(process.env.TEST_DATABASE_URL);if(process.env.DATABASE_URL!==process.env.TEST_DATABASE_URL)throw Error('Equal isolated DB required');process.env.SOURCE_LEADS_PUBLIC_ENABLED='1';});
 beforeEach(()=>{app=express();app.use(express.json());app.use('/admin',createSourceLeadAdmin(()=>admin));app.use('/leads',createSourceLeadRoutes());app.use('/discovery',createDiscoveryRoutes());});
 afterEach(async()=>{const rows=await prisma.externalSourceLead.findMany({where:{OR:[{archiveItemId:{startsWith:prefix}},{archiveItemId:{in:extraArchiveIds}}]},select:{id:true}});await prisma.sourceLeadRecordEvent.deleteMany({where:{leadId:{in:rows.map(r=>r.id)}}});await prisma.externalSourceLead.deleteMany({where:{OR:[{archiveItemId:{startsWith:prefix}},{archiveItemId:{in:extraArchiveIds}}]}});});
 afterAll(async()=>{if(previous===undefined)delete process.env.SOURCE_LEADS_PUBLIC_ENABLED;else process.env.SOURCE_LEADS_PUBLIC_ENABLED=previous;await prisma.$disconnect();});
 test('publishes a bound Shopee observation through the real DB constraint without inventing posting dates',async()=>{
  const shopId=String(Date.now()),itemId=String(Date.now()+1),id='SP'+shopId+'-'+itemId+'-01',url='https://shopee.tw/product/'+shopId+'/'+itemId,at=new Date(Date.now()-3600000).toISOString().replace(/\.\d{3}Z$/,'Z');extraArchiveIds.push(id);
  const f={canonicalUrl:url,title:'合成蝦皮首次查核商品',summary:'合成驗收來源，不是真實販售。',county:null,district:null,publicPlaceName:null,publicAddress:null,latitude:null,longitude:null,postedEarliestAt:null,postedLatestAt:null,checkedAt:new Date().toISOString(),evidence:{sourceUrl:url,sourcePublic:true,publicSourceRef:'source:shopee-item/'+shopId+'.'+itemId,dateRef:'source:shopee-first-observed/'+shopId+'.'+itemId,observedListing:{provider:'SHOPEE',shopId,itemId,firstObservedAt:at,availability:'VISIBLE_PURCHASE_CONTROL'},publicPlace:false,locationType:'SELLER_CONTACT_REQUIRED',sourceMeetingPointConfirmed:false,independentlyReviewed:true,selfWrittenSummary:true,noCopiedTextOrImages:true,noPrivateData:true,sourceCheckRef:'source:synthetic-shopee-check',publicFacts:{priceText:'NT$ 55',currencyStatus:'TWD',priceUnitStatus:'unknown',sourceAccessNotice:'合成來源',originalDateLabel:'刊登日期未提供；首次查核 '+at,locationRelation:'地點待詢問',coordinateQualityNotes:[]}}};
  const saved=await save(id,f);expect(saved.status).toBe(200);const row=(await get(saved.body.results[0].id)).body;const published=await publish(row);expect(published.status).toBe(200);
  const detail=await http.get('/leads/'+row.id+'?presentation=1&photos=2&approximate=1&unlocated=1');expect(detail.status).toBe(200);expect(detail.body.postedLatestAt).toBeNull();expect(detail.body.postedEarliestAt).toBeNull();expect(detail.body.firstObservedAt).toBe(at);expect(detail.body.dateBasis).toBe('FIRST_OBSERVED');
  const page=await http.get('/discovery?q='+encodeURIComponent(f.title));expect(page.status).toBe(200);expect(page.body.items).toHaveLength(1);expect(page.body.items[0].date).toBe(at);expect(page.body.items[0].dateBasis).toBe('COLLECTED');
  const valid=await prisma.externalSourceLead.findUniqueOrThrow({where:{id:row.id}});
  for(const patch of [{evidence:{...valid.evidence as any,observedListing:undefined}},{evidence:{...valid.evidence as any,sourceUrl:'https://example.invalid/unbound'}},{evidence:{...valid.evidence as any,sourceUrl:undefined}},{evidence:{...valid.evidence as any,observedListing:{...(valid.evidence as any).observedListing,shopId:Number(shopId)}}},{evidence:{...valid.evidence as any,observedListing:{...(valid.evidence as any).observedListing,itemId:Number(itemId)}}},{county:'臺北市',district:'中正區',publicPlaceName:'合成點',publicAddress:'合成地址',latitude:25,longitude:121},{canonicalUrl:'https://example.invalid/product/'+shopId+'/'+itemId},{postedEarliestAt:new Date(at)},{recordOrigin:'ARCHIVE'}])await expect(prisma.externalSourceLead.update({where:{id:row.id},data:patch})).rejects.toThrow();
 });
 test('private incomplete draft is queryable only by existing admin; publish rejects it',async()=>{const id=prefix+randomUUID();expect((await http.get('/admin/records')).status).toBe(401);const s=await save(id,{canonicalUrl:facts(id).canonicalUrl,title:'合成待審'});expect(s.status).toBe(200);const r=(await get(s.body.results[0].id)).body;expect(r.status).toBe('PRIVATE_PENDING');expect(r.libraryFileId).toBeUndefined();expect(r.legacyArchive.libraryFileId).toBeNull();expect(r.checkedAt).toBeNull();expect((await http.get('/leads/'+r.id)).status).toBe(404);expect((await publish(r)).status).toBe(409);expect(await prisma.listing.count({where:{title:'合成待審'}})).toBe(0);});
 test('same-ID save,publish,readback,history and on-demand export require no archive transport',async()=>{
  const id=prefix+randomUUID(),f=facts(id),op=randomUUID(),body={operationId:op,items:[{archiveItemId:id,expectedRevision:0,expectedStateHash:null,facts:f}]};
  const s=await post('save',body);expect(s.status).toBe(200);expect((await post('save',body)).body.replayed).toBe(true);expect((await post('save',{...body,items:[{...body.items[0],facts:{...f,title:'不同'}}]})).body.errorCode).toBe('OPERATION_BODY_CONFLICT');
  const r=(await get(s.body.results[0].id)).body,pop=randomUUID();const p=await publish(r,pop);expect(p.status).toBe(200);expect(p.body.qualifiedSupplyAdded).toBe(0);expect((await publish(r,pop)).body.replayed).toBe(true);
  const current=(await get(r.id)).body;expect(current.id).toBe(r.id);expect(current.recordOrigin).toBe('DB_MASTER');expect(current.pendingHash).toBeNull();
  const pub=await http.get('/leads/'+r.id);expect(pub.status).toBe(200);expect(pub.body.stockStatus).toBe('UNKNOWN');expect(pub.body.qualifiedSupply).toBe(false);expect(pub.body).not.toHaveProperty('pendingFacts');expect((await http.get('/leads?bbox=117,20,123.8,26.6')).body.items.some((i:any)=>i.id===r.id)).toBe(true);
  const history=await http.get('/admin/records/'+r.id+'/history?limit=1').set('x-admin-key',admin);expect(history.body.items).toHaveLength(1);expect(history.body.nextCursor).toBeTruthy();expect((await http.get('/admin/records/'+r.id+'/history?cursor='+history.body.nextCursor).set('x-admin-key',admin)).body.items).toHaveLength(1);
  const exported=await http.get('/admin/records/'+r.id+'/export?format=json').set('x-admin-key',admin);expect(exported.body.backupOnly).toBe(true);expect(exported.body.record.id).toBe(r.id);expect(exported.body.authoritativeStore).toBe('DATABASE');
  expect((await http.post('/admin/import').set('x-admin-key',admin).send({items:[{...f,archiveItemId:id,libraryFileId:'libfile_'+'a'.repeat(32),archiveVersion:1,archiveSha256:'a'.repeat(64)}],dryRun:false})).body.errorCode).toBe('DB_RECORD_USE_RECORDS_ROUTE');
 });
 test('history gives every before in full while the table stores only those that the previous event does not already hold',async()=>{
  const id=prefix+randomUUID(),f=facts(id),s=await save(id,f),r=(await get(s.body.results[0].id)).body;
  expect((await publish(r)).status).toBe(200);
  const live=(await get(r.id)).body;expect((await save(id,{...f,title:'合成改過標題'},live)).status).toBe(200);
  // Changed without an event, so the next event has to keep what it saw.
  await prisma.externalSourceLead.update({where:{id:r.id},data:{pendingEvidenceRef:'source:synthetic-changed-outside'}});
  expect((await publish((await get(r.id)).body)).status).toBe(200);
  const withdrawn=await http.post('/admin/'+r.id+'/withdraw').set('x-admin-key',admin).send({reasonRef:'review:synthetic-withdraw'});expect(withdrawn.status).toBe(200);
  const stored=await prisma.sourceLeadRecordEvent.findMany({where:{leadId:r.id},orderBy:[{createdAt:'asc'},{id:'asc'}]});
  expect(stored.map(e=>[e.action,e.beforeSnapshot!==null])).toEqual([['SAVE',false],['PUBLISH',false],['SAVE',false],['PUBLISH',true],['WITHDRAW',false]]);
  const read=(q:string)=>http.get('/admin/records/'+r.id+'/history?'+q).set('x-admin-key',admin),all=(await read('limit=100')).body.items;
  expect(all.map((e:any)=>e.beforeSnapshot?.status??null)).toEqual([null,'PRIVATE_PENDING','PUBLISHED','PUBLISHED','PUBLISHED']);
  for(const i of [1,2,4])expect(all[i].beforeSnapshot).toEqual(all[i-1].afterSnapshot.record);
  expect(all[3].beforeSnapshot).toEqual({...all[2].afterSnapshot.record,pendingEvidenceRef:'source:synthetic-changed-outside',updatedAt:all[3].beforeSnapshot.updatedAt});
  // The same answer one page at a time, where the previous event is on another page.
  const paged:any[]=[];let cursor='';do{const page=(await read('limit=1'+(cursor&&'&cursor='+cursor))).body;paged.push(...page.items);cursor=page.nextCursor??'';}while(cursor);
  expect(paged).toEqual(all);
 });
 test('current DB state conflict and source-reference retiming reject; an older source check still publishes (no passive expiry)',async()=>{const id=prefix+randomUUID(),f=facts(id),s=await save(id,f),r=(await get(s.body.results[0].id)).body;expect((await save(id,f,{...r,recordRevision:99})).body.errorCode).toBe('RECORD_STATE_CONFLICT');expect((await save(id,{...f,checkedAt:new Date(Date.now()-15*86400000).toISOString()},r)).body.errorCode).toBe('SOURCE_CHECK_REFERENCE_TIME_CONFLICT');const stale={...f,checkedAt:new Date(Date.now()-15*86400000).toISOString(),evidence:{...f.evidence,sourceCheckRef:'source:synthetic-new-stale'}};const ss=await save(id,stale,r);expect(ss.status).toBe(200);const rr=(await get(r.id)).body;expect((await publish(rr)).status).toBe(200);expect((await http.get('/leads/'+r.id)).status).toBe(200);});
 test('existing expired published UUID and historical archive preserved; sold signal cannot resurrect',async()=>{
  const id=prefix+randomUUID(),f=facts(id);const {sourceCheckRef,...legacyEvidence}=f.evidence;
  const imp=await http.post('/admin/import').set('x-admin-key',admin).send({items:[{...f,evidence:legacyEvidence,archiveItemId:id,libraryFileId:'libfile_'+'a'.repeat(32),archiveVersion:16,archiveSha256:'a'.repeat(64)}],dryRun:false});expect(imp.status).toBe(200);const uuid=imp.body.ids[0];await prisma.externalSourceLead.update({where:{id:uuid},data:{checkedAt:new Date(Date.now()-15*86400000)}});expect((await http.get('/leads/'+uuid)).status).toBe(404);
  const before=(await get(uuid)).body;expect((await save(id,f,before)).status).toBe(200);const pending=(await get(uuid)).body;expect((await publish(pending)).status).toBe(200);const live=(await get(uuid)).body;expect(live.legacyArchive.version).toBe(16);expect(live.legacyArchive.historicalOnly).toBe(true);expect((await http.get('/leads/'+uuid)).status).toBe(200);
  const sold={...f,sourceClaimState:'SOLD',stateEvidenceRef:'source:synthetic-sold'};expect((await save(id,sold,live)).status).toBe(200);const hidden=(await get(uuid)).body;expect(hidden.status).toBe('WITHDRAWN');expect((await http.get('/leads/'+uuid)).status).toBe(404);expect((await publish(hidden)).status).toBe(409);
 });
 test('a record a source re-check withdrew reopens only on a newer check of the same page, then publishes like any draft',async()=>{
  const id=prefix+randomUUID(),base=facts(id),ago=(minutes:number)=>new Date(Date.now()-minutes*60000).toISOString();
  const seen=(minutes:number,tag:string,more:any={})=>({...base,postedEarliestAt:ago(4500),postedLatestAt:ago(4500),checkedAt:ago(minutes),evidence:{...base.evidence,sourceCheckRef:'source:synthetic-'+tag+'-'+id},...more});
  const reopen=(r:any,f:any,op=randomUUID(),confirm:any=true)=>post('reopen',{operationId:op,confirmSourceAvailableAgain:confirm,items:[{id:r.id,expectedRevision:r.recordRevision,expectedStateHash:r.stateHash,facts:f}]});
  const first=await save(id,seen(120,'first'));expect(first.status).toBe(200);const uuid=first.body.results[0].id;expect((await publish((await get(uuid)).body)).status).toBe(200);
  const live=(await get(uuid)).body;expect((await reopen(live,seen(1,'live'))).body.errorCode).toBe('WITHDRAWN_RECORD_REQUIRED');
  expect((await save(id,seen(60,'sold',{sourceClaimState:'SOLD',stateEvidenceRef:'source:synthetic-sold-'+id}),live)).status).toBe(200);
  const gone=(await get(uuid)).body;expect(gone.status).toBe('WITHDRAWN');expect((await http.get('/leads/'+uuid)).status).toBe(404);expect((await publish(gone)).status).toBe(409);
  // What does not reopen: no explicit confirmation, a claim that is still sold, a check no newer than the withdrawal, another page, a stale revision.
  expect((await reopen(gone,seen(30,'again'),randomUUID(),'yes')).body.errorCode).toBe('ONE_TO_20_REOPENED_RECORDS_REQUIRED');
  expect((await reopen(gone,seen(30,'again',{sourceClaimState:'SOLD',stateEvidenceRef:'source:synthetic-sold-'+id}))).body.errorCode).toBe('FRESH_AVAILABLE_SOURCE_CHECK_REQUIRED');
  expect((await reopen(gone,seen(90,'older'))).body.errorCode).toBe('FRESH_AVAILABLE_SOURCE_CHECK_REQUIRED');
  expect((await reopen(gone,seen(60,'same-minute',{checkedAt:gone.pendingFacts.checkedAt}))).body.errorCode).toBe('FRESH_AVAILABLE_SOURCE_CHECK_REQUIRED');
  const elsewhere=base.canonicalUrl+'9';expect((await reopen(gone,seen(30,'again',{canonicalUrl:elsewhere,evidence:{...base.evidence,sourceUrl:elsewhere,sourceCheckRef:'source:synthetic-again-'+id}}))).body.errorCode).toBe('RECORD_STATE_CONFLICT');
  expect((await reopen({...gone,recordRevision:gone.recordRevision+1},seen(30,'again'))).body.errorCode).toBe('RECORD_STATE_CONFLICT');
  expect((await get(uuid)).body.stateHash).toBe(gone.stateHash);
  const again=seen(30,'again'),op=randomUUID(),opened=await reopen(gone,again,op);
  expect(opened.status).toBe(200);expect(opened.body).toMatchObject({replayed:false,recordsReopened:1,sourceReferencesPublished:0,qualifiedSupplyAdded:0});expect(opened.body.results[0]).toMatchObject({id:uuid,status:'PRIVATE_PENDING',revision:gone.recordRevision+1});
  expect((await reopen(gone,again,op)).body.replayed).toBe(true);expect((await reopen(gone,seen(20,'other'),op)).body.errorCode).toBe('OPERATION_BODY_CONFLICT');
  const draft=(await get(uuid)).body;expect(draft).toMatchObject({status:'PRIVATE_PENDING',sourceClaimState:'UNKNOWN',pendingHash:opened.body.results[0].pendingHash});expect(draft.pendingFacts.checkedAt).toBe(again.checkedAt);
  expect((await http.get('/leads/'+uuid)).status).toBe(404);
  expect((await publish(draft)).status).toBe(200);const back=(await get(uuid)).body;expect(back.status).toBe('PUBLISHED');expect(back.id).toBe(uuid);expect(new Date(back.checkedAt).toISOString()).toBe(again.checkedAt);expect((await http.get('/leads/'+uuid)).status).toBe(200);
  const history=await http.get('/admin/records/'+uuid+'/history?limit=100').set('x-admin-key',admin);expect(history.body.items.map((e:any)=>e.action)).toEqual(['SAVE','PUBLISH','SAVE','REOPEN','PUBLISH']);
  const event=history.body.items[3];expect(event.sourceCheckRef).toBe(again.evidence.sourceCheckRef);expect(event.beforeSnapshot.status).toBe('WITHDRAWN');expect(event.afterSnapshot.record.status).toBe('PRIVATE_PENDING');
 });
 test('reopening needs a check from the last 48 hours, refuses an administrative takedown and is not open to draft-only managers',async()=>{
  const id=prefix+randomUUID(),base=facts(id),ago=(hours:number)=>new Date(Date.now()-hours*3600000).toISOString();
  const seen=(hours:number,tag:string,more:any={})=>({...base,postedEarliestAt:ago(80),postedLatestAt:ago(80),checkedAt:ago(hours),evidence:{...base.evidence,sourceCheckRef:'source:synthetic-'+tag+'-'+id},...more});
  const reopen=(r:any,f:any)=>post('reopen',{operationId:randomUUID(),confirmSourceAvailableAgain:true,items:[{id:r.id,expectedRevision:r.recordRevision,expectedStateHash:r.stateHash,facts:f}]});
  const first=await save(id,seen(60,'first'));expect(first.status).toBe(200);const uuid=first.body.results[0].id;expect((await publish((await get(uuid)).body)).status).toBe(200);
  expect((await save(id,seen(55,'sold',{sourceClaimState:'WITHDRAWN',stateEvidenceRef:'source:synthetic-removed-'+id}),(await get(uuid)).body)).status).toBe(200);
  const gone=(await get(uuid)).body;expect(gone.status).toBe('WITHDRAWN');
  expect((await reopen(gone,seen(50,'two-days-old'))).body.errorCode).toBe('FRESH_AVAILABLE_SOURCE_CHECK_REQUIRED');
  const {sourceCheckRef:_unbound,...unbound}=base.evidence;expect((await reopen(gone,seen(1,'unbound',{evidence:unbound}))).body.errorCode).toBe('FRESH_AVAILABLE_SOURCE_CHECK_REQUIRED');
  expect((await http.post('/admin/'+uuid+'/withdraw').set('x-admin-key',admin).send({reasonRef:'review:synthetic-takedown'})).status).toBe(200);
  const taken=(await get(uuid)).body;expect((await reopen(taken,seen(1,'after-takedown'))).body.errorCode).toBe('ADMIN_WITHDRAWAL_NOT_REOPENED');expect((await get(uuid)).body.status).toBe('WITHDRAWN');
  const {createSourceLeadRecordRoutes}=require('../../routes/sourceLeadRecordRoutes');app.use('/draft-only',createSourceLeadRecordRoutes({draftOnly:true}));
  const denied=await http.post('/draft-only/reopen').send({operationId:randomUUID(),confirmSourceAvailableAgain:true,items:[]});expect(denied.status).toBe(403);expect(denied.body.errorCode).toBe('MANAGER_REOPEN_NOT_ALLOWED');
 });
 test('a DB draft without a seller meeting point publishes only as a labelled county illustration',async()=>{
  const {countyIllustration,COUNTY_ILLUSTRATION_SOURCE}=require('../../lib/sourceCountyIllustration');
  const id=prefix+randomUUID(),url='https://www.facebook.com/groups/123456789/posts/'+id,p=countyIllustration('臺中市'),at=new Date(Date.now()-3600000).toISOString();
  const f={canonicalUrl:url,title:'合成概略位置商品',summary:'合成測試，賣家未指定面交點，請私訊賣家洽詢自取。',county:'臺中市',district:'行政區未明示',publicPlaceName:'臺中市概略示意位置',publicAddress:'臺中市（概略位置，非取貨點）',latitude:p.latitude,longitude:p.longitude,postedEarliestAt:at,postedLatestAt:at,checkedAt:new Date().toISOString(),
   evidence:{sourceUrl:url,sourcePublic:true,publicSourceRef:'source:synthetic-public',dateRef:'source:synthetic-date',locationRef:'source:synthetic-county',coordinateRef:'source:post-dataset-25489',locationSourceUrl:url,coordinateSourceUrl:COUNTY_ILLUSTRATION_SOURCE,publicPlace:false,locationType:'COUNTY_ILLUSTRATION',sourceMeetingPointConfirmed:false,independentlyReviewed:true,selfWrittenSummary:true,noCopiedTextOrImages:true,noPrivateData:true,sourceCheckRef:'source:synthetic-check-'+id,
    countyIllustration:{county:'臺中市',sourceUrl:url,sourceCountyRef:'source:synthetic-county-'+id,representativeKey:p.key,approvalRef:'review:synthetic-approval',districtStatus:'UNKNOWN'}}};
  const s=await save(id,f);expect(s.status).toBe(200);const r=(await get(s.body.results[0].id)).body;
  expect((await publish(r)).status).toBe(200);
  expect((await http.get('/leads/'+r.id)).status).toBe(404);
  const pub=await http.get('/leads/'+r.id+'?approximate=1');expect(pub.status).toBe(200);expect(pub.body.locationPrecision).toBe('COUNTY_ILLUSTRATION');expect(pub.body.district).toBe('行政區未明示');expect(pub.body.notice).toContain('非取貨點');
 });
 test('a DB record without any area publishes off-map and only for opt-in clients',async()=>{
  const id=prefix+randomUUID(),url='https://www.facebook.com/groups/123456789/posts/'+id,at=new Date(Date.now()-3600000).toISOString();
  const f={canonicalUrl:url,title:'合成無地區商品',summary:'合成測試，賣家未提供地區，面交地點需聯絡賣家。',county:null,district:null,publicPlaceName:null,publicAddress:null,latitude:null,longitude:null,postedEarliestAt:at,postedLatestAt:at,checkedAt:new Date().toISOString(),
   evidence:{sourceUrl:url,sourcePublic:true,publicSourceRef:'source:synthetic-public',dateRef:'source:synthetic-date',publicPlace:false,locationType:'SELLER_CONTACT_REQUIRED',sourceMeetingPointConfirmed:false,independentlyReviewed:true,selfWrittenSummary:true,noCopiedTextOrImages:true,noPrivateData:true,sourceCheckRef:'source:synthetic-check-'+id}};
  expect((await save(id,{...f,county:'臺南市'})).body.errorCode).toBe('BOUND_CONTACT_LOCATION_REQUIRED');
  const s=await save(id,f);expect(s.status).toBe(200);const r=(await get(s.body.results[0].id)).body;
  expect((await publish(r)).status).toBe(200);
  expect((await http.get('/leads/'+r.id+'?approximate=1')).status).toBe(404);
  const one=await http.get('/leads/'+r.id+'?approximate=1&unlocated=1');expect(one.status).toBe(200);expect(one.body.locationPrecision).toBe('CONTACT_FOR_LOCATION');expect(one.body.latitude).toBeNull();expect(one.body.notice).toContain('請先問賣家');
  const ids=async(qs:string)=>(await http.get('/leads?'+qs)).body.items.map((i:any)=>i.id);
  expect(await ids('bbox=117,20,123.8,26.6&q=合成無地區')).not.toContain(r.id);
  expect(await ids('bbox=120,22,120.1,22.1&q=合成無地區&unlocated=1')).toContain(r.id);
  expect((await http.get('/leads?unlocated=yes')).status).toBe(409);
 });
 test('DB record photos: Flickr upload receipt -> per-item assignment -> public gallery, replay-safe',async()=>{
  const sharp=require('sharp'),jpeg=await sharp({create:{width:8,height:8,channels:3,background:'#c33'}}).jpeg().toBuffer();
  const env={...process.env};Object.assign(process.env,{ADMIN_API_KEY:'synthetic-receipt-key',FLICKR_API_KEY:'k',FLICKR_API_SECRET:'s',FLICKR_OAUTH_TOKEN:'t',FLICKR_OAUTH_TOKEN_SECRET:'ts'});
  let next=777000;const real=global.fetch;
  const fake=jest.spyOn(global,'fetch').mockImplementation(async(input:any,init?:any)=>{const u=String(input);
   if(u.startsWith('https://up.flickr.com/'))return new Response('<rsp stat="ok"><photoid>'+(++next)+'</photoid></rsp>');
   if(u.startsWith('https://www.flickr.com/services/rest/')){const id=new URL(u).searchParams.get('photo_id');return Response.json({stat:'ok',sizes:{size:[{label:'Large 1600',source:'https://live.staticflickr.com/65535/'+id+'_abcd1234_h.jpg'},{label:'Small 320',source:'https://live.staticflickr.com/65535/'+id+'_abcd1234_n.jpg'}]}});}
   if(u.startsWith('https://live.staticflickr.com/'))return new Response(jpeg,{headers:{'content-type':'image/jpeg','content-length':String(jpeg.length)}});
   return real(input,init);});
  try{
   const id=prefix+randomUUID(),f=facts(id),s=await save(id,f),r=(await get(s.body.results[0].id)).body;expect((await publish(r)).status).toBe(200);
   const upload=(photo:string)=>http.post('/admin/records/'+r.id+'/photo-uploads?sourcePhotoId='+photo).set('x-admin-key',admin).set('Content-Type','image/jpeg').send(jpeg);
   const a=await upload('901');expect(a.status).toBe(200);expect(a.body.imageSource).toMatch(/^https:\/\/live\.staticflickr\.com\//);
   expect((await http.post('/admin/records/'+r.id+'/photo-uploads?sourcePhotoId=902').set('Content-Type','image/jpeg').send(jpeg)).status).toBe(401);
   const live=(await get(r.id)).body,op=randomUUID();
   const assignment={checkedAt:f.checkedAt,sourceRevision:'synthetic-photo-viewer',reviewRef:'review:synthetic-photo-assignment',rightsEvidenceRef:'consent:synthetic-hank-photo-backup',coverage:'FULL_POST',photos:[{sourcePhotoId:'900',classification:'OTHER_VARIANT'},{sourcePhotoId:'901',classification:'SAME_ITEM',archiveItemId:id}]};
   const body={operationId:op,expectedRevision:live.recordRevision,expectedStateHash:live.stateHash,assignment,uploads:[a.body]};
   expect((await post(r.id+'/photos',{...body,uploads:[{...a.body,photoId:'1'}]})).body.errorCode).toBe('PHOTO_RECEIPT_INVALID');
   const bound=await post(r.id+'/photos',body);expect(bound.status).toBe(200);expect(bound.body.results[0].photos).toBe(1);expect((await post(r.id+'/photos',body)).body.replayed).toBe(true);
   expect((await post(r.id+'/photos',{...body,operationId:randomUUID()})).body.errorCode).toBe('RECORD_STATE_CONFLICT');
   const pub=await http.get('/leads/'+r.id+'?presentation=1&photos=2');expect(pub.status).toBe(200);expect(pub.body.media).toHaveLength(1);expect(pub.body.photoCompleteness).toMatchObject({status:'IMPORTED_COMPLETE',sourceCount:1,importedCount:1});
   const img=await http.get('/leads/'+r.id+'/media/'+pub.body.media[0].id+'/image');expect(img.status).toBe(200);expect(img.headers['content-type']).toBe('image/jpeg');
   // A later re-check republish keeps the photos without re-uploading.
   const again=(await get(r.id)).body,checked=new Date(Date.now()-60000).toISOString(),f2={...f,checkedAt:checked,evidence:{...f.evidence,sourceCheckRef:'source:synthetic-photo-recheck'}};
   const s2=await save(id,f2,again);expect(s2.status).toBe(200);expect((await publish((await get(r.id)).body)).status).toBe(200);
   expect((await http.get('/leads/'+r.id+'?presentation=1&photos=2')).body.media).toHaveLength(1);
  }finally{fake.mockRestore();process.env=env;}
 });
 test('first-batch cap is20 and a bad batch is atomic',async()=>{const rows=Array.from({length:21},()=>{const id=prefix+randomUUID();return {archiveItemId:id,expectedRevision:0,expectedStateHash:null,facts:facts(id)};});expect((await post('save',{operationId:randomUUID(),items:rows})).body.errorCode).toBe('ONE_TO_20_RECORDS_REQUIRED');const bad=[rows[0],{...rows[1],facts:{...rows[1].facts,summary:'private@example.com'}}];expect((await post('save',{operationId:randomUUID(),items:bad})).status).toBe(409);expect(await prisma.externalSourceLead.count({where:{OR:[{archiveItemId:{startsWith:prefix}},{archiveItemId:{in:extraArchiveIds}}]}})).toBe(0);});
});
