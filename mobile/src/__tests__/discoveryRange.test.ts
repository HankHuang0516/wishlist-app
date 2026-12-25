import {readFileSync} from 'node:fs';
import {test,expect,vi} from 'vitest';
import {continueDiscoveryRange,readDiscoveryRange} from '../discoveryRange';
const page=(start:number,count:number,snapshot='stable')=>({items:Array.from({length:count},(_,i)=>({key:String(start+i)})),nextCursor:start+count<96?String(start+count):null,snapshot,total:96});
test('an explicit mode switch re-reads all72 previously loaded rows with fresh geometry',async()=>{
 const read=vi.fn(async(cursor:string)=>page(Number(cursor||0),24));
 const result=await readDiscoveryRange(read,72,()=>false);
 expect(result.items).toHaveLength(72);expect(result.items[71].key).toBe('71');expect(read.mock.calls.map(c=>c[0])).toEqual(['','24','48']);
});
test('does not mix snapshots or repeat a cursor on restoration',async()=>{
 await expect(readDiscoveryRange(async c=>page(Number(c||0),24,c?'changed':'stable'),72,()=>false,async()=>{})).rejects.toThrow('Discovery range changed');
 await expect(readDiscoveryRange(async c=>({...page(Number(c||0),24),nextCursor:'24'}),72,()=>false)).rejects.toThrow('Repeated discovery cursor');
});
test('a cancelled account/query cannot issue another range read',async()=>{
 const read=vi.fn(async()=>page(0,24));const result=await readDiscoveryRange(read,72,()=>true);
 expect(read).toHaveBeenCalledTimes(1);expect(result.items).toHaveLength(24);
});
const none=async()=>{},changed=()=>Object.assign(Error('409'),{code:'DISCOVERY_RESULTS_CHANGED'});
test('starts over when products change part-way, and gives up after three',async()=>{
 let left=2;const read=vi.fn(async(cursor:string)=>{if(cursor&&left-->0)throw changed();return page(Number(cursor||0),24);});
 expect((await readDiscoveryRange(read,48,()=>false,none)).items).toHaveLength(48);expect(read.mock.calls.map(c=>c[0])).toEqual(['','24','','24','','24']);
 const never=vi.fn(async(cursor:string)=>{if(cursor)throw changed();return page(0,24);});
 await expect(readDiscoveryRange(never,48,()=>false,none)).rejects.toThrow('409');expect(never).toHaveBeenCalledTimes(6);
 const offline=vi.fn(async()=>{throw Error('offline');});await expect(readDiscoveryRange(offline,48,()=>false,none)).rejects.toThrow('offline');expect(offline).toHaveBeenCalledTimes(1);
});
test('going on after a change keeps the shown order, adds what is new after it, and drops only what is really gone',async()=>{
 const shown={items:[{key:'a',price:1},{key:'b',price:1},{key:'sold',price:1}],nextCursor:'x',snapshot:'one',total:9};
 const all=[{key:'new',price:5},{key:'a',price:2},{key:'b',price:1},{key:'c',price:1},{key:'d',price:1}];
 const result=(count:number)=>async()=>({items:all.slice(0,count),nextCursor:count<all.length?'y':null,snapshot:'two',total:all.length});
 expect((await continueDiscoveryRange(result(4),shown,()=>false,none)).items.map(p=>p.key+p.price)).toEqual(['a2','b1','sold1','new5','c1']);
 expect((await continueDiscoveryRange(result(5),shown,()=>false,none)).items.map(p=>p.key)).toEqual(['a','b','new','c','d']);
});
test('the App list goes on by itself too, and a failed batch says so at the end of the list',()=>{
 const source=readFileSync(new URL('../NativeDiscovery.tsx',import.meta.url),'utf8');
 expect(source).toContain('continueDiscoveryRange(read,shown,gone)');expect(source).not.toContain('請重新整理後繼續');
 expect(source.slice(source.indexOf('ListFooterComponent='))).toMatch(/載入更多商品[^\n]*\{!!moreIssue&&<Text accessibilityRole="alert"/);
});
