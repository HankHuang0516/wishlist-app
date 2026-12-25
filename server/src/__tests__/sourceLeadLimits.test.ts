import express from 'express';
import request from 'supertest';
import {sourceLeadLimits,THUMBNAILS_PER_MINUTE} from '../middleware/sourceLeadLimits';
const media='/11111111-1111-4111-8111-111111111111/media/22222222-2222-4222-8222-222222222222/thumbnail';
let running:import('http').Server;
beforeEach(async()=>{const a=express();a.use(sourceLeadLimits());a.use((_q,r)=>r.sendStatus(200));running=a.listen(0,'127.0.0.1');await new Promise<void>(resolve=>running.once('listening',resolve));});
afterEach(async()=>{await new Promise<void>((resolve,reject)=>running.close(error=>error?reject(error):resolve()));});
// Measured 2026-12-25: 220 thumbnails in 30 seconds of fast scrolling on a computer. The limit of 120 a minute left grey squares after 16 seconds.
test('a fast scroller is not cut off, thumbnails cannot consume the query or full-size budgets, and every budget still stops abuse',async()=>{
 const a=running,image=media.replace(/thumbnail$/,'image');expect(THUMBNAILS_PER_MINUTE).toBeGreaterThanOrEqual(2*440);
 for(let i=0;i<THUMBNAILS_PER_MINUTE;i++)expect((await request(a).get(media)).status).toBe(200);
 expect((await request(a).get(media)).status).toBe(429);
 for(let i=0;i<120;i++)expect((await request(a).get(image)).status).toBe(200);
 expect((await request(a).get(image)).status).toBe(429);
 expect((await request(a).get('/?cursor=next')).status).toBe(200);
 expect((await request(a).get('/summary')).status).toBe(200);
 expect((await request(a).post('/11111111-1111-4111-8111-111111111111/inquiry')).status).toBe(200);
},15000);
test('query exhaustion still rejects requests and cannot consume the image budget or bypass inquiry protection',async()=>{
 const a=running;for(let i=0;i<120;i++)expect((await request(a).get('/')).status).toBe(200);
 expect((await request(a).get('/')).status).toBe(429);
 expect((await request(a).post(media)).status).toBe(429);
 expect((await request(a).get(media)).status).toBe(200);
});
