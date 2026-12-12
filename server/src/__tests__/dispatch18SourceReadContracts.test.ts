import express from 'express';
import { createLoopbackRequest } from './integration/loopbackHttp';
import { createSourceLeadRoutes } from '../routes/sourceLeadRoutes';
import { createPublicListingReportRoutes } from '../routes/publicListingReportRoutes';
import { publicLeadList } from '../lib/publicLeadList';
import { catalogSourceMap } from '../lib/publicCatalog';
import prisma from '../lib/prisma';

jest.mock('../lib/prisma',()=>({__esModule:true,default:{externalSourceLead:{findMany:jest.fn()}}}));
jest.mock('../lib/publicLeadList',()=>({publicLeadList:jest.fn()}));
jest.mock('../lib/publicCatalog',()=>({catalogReady:jest.fn(async()=>true),catalogSourceMap:jest.fn()}));

const read={list:publicLeadList as jest.Mock,map:catalogSourceMap as jest.Mock,coords:prisma.externalSourceLead.findMany as jest.Mock};
const wasEnabled=process.env.SOURCE_LEADS_PUBLIC_ENABLED;
const now=Date.parse('2026-11-05T04:30:05.000Z');
const snapshot={
 asOf:'2026-11-05T04:30:00.000Z',buckets:[],last60Minutes:0,
 coverageStart:'2026-10-12T09:13:54.811Z',latestFirstPublishAt:null,firstPublishedNotPublishedNow:0,
 records:{total:0,published:0,privatePending:0,withdrawn:0,publishedWithoutPublishEvent:0},
 privatePendingNotUpdatedIn24h:0,oldestPrivatePendingUpdateAt:null,publicSearchEnabled:true,publiclyVisible:0,
};
const reportProvider=jest.fn(async()=>({snapshot,stale:false}));
const app=express();
app.use('/api/source-leads',createSourceLeadRoutes());
app.use('/api/public/listing-report',createPublicListingReportRoutes({provider:reportProvider,clock:()=>now}));
const http=createLoopbackRequest(app);

beforeEach(()=>{process.env.SOURCE_LEADS_PUBLIC_ENABLED='1';});
afterAll(()=>{
 if(wasEnabled===undefined)delete process.env.SOURCE_LEADS_PUBLIC_ENABLED;
 else process.env.SOURCE_LEADS_PUBLIC_ENABLED=wasEnabled;
});

it.each([
 ['list','/api/source-leads',{items:[],nextCursor:null},{items:[],nextCursor:null,enabled:true}],
 ['map','/api/source-leads/map',{total:0,points:[]},{total:0,points:[],enabled:true}],
 ['coords','/api/source-leads/coordinate-layer',[],{items:[],enabled:true,license:'ODbL-1.0'}],
] as const)('returns an empty public %s result and distinguishes a temporary read failure',async(kind,url,value,body)=>{
 read[kind].mockResolvedValueOnce(value).mockRejectedValueOnce(Error('synthetic read unavailable'));
 const good=await http.get(url);
 expect(good.status).toBe(200);
 expect(good.body).toMatchObject(body);
 const unavailable=await http.get(url);
 expect(unavailable.status).toBe(503);
 expect(unavailable.body).toEqual({errorCode:'SOURCE_LEAD_UNAVAILABLE'});
 expect(read[kind]).toHaveBeenCalledTimes(2);
});

it('serves the public listing report and rejects an out-of-range hour count without reading it again',async()=>{
 const url='/api/public/listing-report';
 const good=await http.get(url+'?hours=1');
 expect(good.status).toBe(200);
 expect(good.body).toMatchObject({report:'wishlist-listing-results',hourly:{requestedHours:1}});
 const bad=await http.get(url+'?hours=0');
 expect(bad.status).toBe(400);
 expect(bad.body).toMatchObject({errorCode:'INVALID_QUERY'});
 const head=await http.head(url);
 expect(head.status).toBe(405);
 expect(head.headers.allow).toBe('GET');
 expect(reportProvider).toHaveBeenCalledTimes(1);
});
