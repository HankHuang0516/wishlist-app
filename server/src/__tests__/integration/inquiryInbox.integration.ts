/** Real local PostgreSQL and HTTP: the 代問 inbox is newest activity first, with each room's activityAt, across pages. */
import express from 'express';
import {randomUUID} from 'crypto';
import prisma from '../../lib/prisma';
import {createSourceLeadRoutes} from '../../routes/sourceLeadRoutes';
import {createLoopbackRequest} from './loopbackHttp';
import {fixture} from './consignmentFixture';
const run=process.env.TEST_DATABASE_URL?describe:describe.skip;
run('代問 inbox order',()=>{
 const app=express();app.use(express.json());app.use('/leads',createSourceLeadRoutes());const http=createLoopbackRequest(app);
 let buyer:number,key:string,leads:string[]=[];
 beforeAll(()=>{require('../../../../scripts/assert-test-database.cjs').assertTestDatabase(process.env.TEST_DATABASE_URL);if(process.env.DATABASE_URL!==process.env.TEST_DATABASE_URL)throw Error('isolated DB required');});
 beforeEach(async()=>{key=randomUUID();buyer=(await prisma.user.create({data:{phoneNumber:'synthetic-inbox-'+key,password:'unused',apiKey:key}})).id;leads=[];});
 afterEach(async()=>{await prisma.sourceLeadInquiry.deleteMany({where:{buyerUserId:buyer}});await prisma.user.deleteMany({where:{id:buyer}});await prisma.externalSourceLead.deleteMany({where:{id:{in:leads}}});});
 test('27 rooms come newest activity first on two pages; a seller reply moves a room up; reading does not',async()=>{
  const base=Date.parse('2026-12-01T00:00:00Z'),ids:string[]=[];
  for(let i=0;i<27;i++){const f=fixture().lead;f.archiveItemId='SYNTHETIC-INBOX-'+randomUUID();const lead=await prisma.externalSourceLead.create({data:f});leads.push(lead.id);
   // Created i hours after base, so the newest is the last one created.
   const room=await prisma.sourceLeadInquiry.create({data:{leadId:lead.id,buyerUserId:buyer,leadContentHash:'synthetic',createdAt:new Date(base+i*3600000),
    events:[{requestId:randomUUID(),action:'ASK',text:'合成問題',at:new Date(base+i*3600000).toISOString()}]}});ids.push(room.id);}
  // The oldest room gets a seller reply now: it moves to the top. Another room is read: it does not move.
  await prisma.sourceLeadInquiry.update({where:{id:ids[0]},data:{events:[{requestId:randomUUID(),action:'ASK',text:'合成問題',at:new Date(base).toISOString()},{requestId:randomUUID(),action:'SELLER_REPLY',text:'合成回覆',at:new Date(base+100*3600000).toISOString()}],replySequence:1}});
  await prisma.sourceLeadInquiry.update({where:{id:ids[1]},data:{lastReadReplySequence:0,updatedAt:new Date(base+200*3600000)}});
  const first=await http.get('/leads/inquiries/mine').set('x-api-key',key);expect(first.status).toBe(200);expect(first.body.items).toHaveLength(25);
  const second=await http.get('/leads/inquiries/mine?cursor='+first.body.nextCursor).set('x-api-key',key);expect(second.body.nextCursor).toBeNull();
  const all=[...first.body.items,...second.body.items];
  expect(all.map((r:any)=>r.id)).toEqual([ids[0],...ids.slice(1).reverse()]);
  expect(all[0].activityAt).toBe(new Date(base+100*3600000).toISOString());expect(all[1].activityAt).toBe(new Date(base+26*3600000).toISOString());
  expect(all[all.length-1].id).toBe(ids[1]);
  expect((await http.get('/leads/inquiries/mine?cursor='+randomUUID()).set('x-api-key',key)).body).toEqual({items:[],nextCursor:null});
 });
});
