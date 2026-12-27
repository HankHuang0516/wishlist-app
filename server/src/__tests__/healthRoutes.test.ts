import express from 'express';
import request from 'supertest';
import {createHealthRoutes} from '../routes/healthRoutes';

const site=(query:()=>Promise<unknown>,options={})=>{const db={$queryRaw:jest.fn(query)},app=express();app.use('/api/health',createHealthRoutes(db,options));return {db,ask:()=>request(app).get('/api/health')};};
const pause=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));

describe('GET /api/health',()=>{
 test('200 when the database answers, never cached',async()=>{const {ask}=site(async()=>[1]),r=await ask();expect(r.status).toBe(200);expect(r.body).toEqual({ok:true});expect(r.headers['cache-control']).toBe('no-store');});
 test('503 when the database refuses, and says nothing about why',async()=>{const {ask}=site(async()=>{throw Error('password in here');}),r=await ask();expect(r.status).toBe(503);expect(r.body).toEqual({ok:false});});
 test('many callers share one query; a later one asks again',async()=>{
  const {db,ask}=site(async()=>{await pause(20);return [1];},{reuseMs:60});
  await Promise.all(Array.from({length:20},()=>ask()));expect(db.$queryRaw).toHaveBeenCalledTimes(1);
  await pause(90);await ask();expect(db.$queryRaw).toHaveBeenCalledTimes(2);
 });
 test('a database that hangs gives 503 in time and never piles up queries; it recovers by itself',async()=>{
  let answer:(v:unknown)=>void=()=>{};const {db,ask}=site(()=>new Promise(resolve=>{answer=resolve;}),{timeoutMs:30,reuseMs:5});
  for(let i=0;i<4;i++){expect((await ask()).status).toBe(503);await pause(10);}
  expect(db.$queryRaw).toHaveBeenCalledTimes(1);
  answer([1]);await pause(10);db.$queryRaw.mockImplementation(async()=>[1]);expect((await ask()).status).toBe(200);
 });
});
