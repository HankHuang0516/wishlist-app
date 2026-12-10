import {describe,expect,it} from 'vitest';
import {discoveryRequest,parseDiscovery,defaultDiscovery} from './discovery';
// A map read: one product and the whole result's places; their counts add up to the located total.
const base={complete:true,items:[],categories:[],counties:[],total:5,counts:{listing:2,source:3,external:0},nextCursor:null,snapshot:'s1',generatedAt:'2026-12-10T00:00:00.000Z',unknownPriceExcluded:false,
 mapTotals:{located:3,unmapped:2},mapPoints:[{coordinates:[120.68,24.15],count:2,previews:['https://example.invalid/a']},{coordinates:[121.5,25.05],count:1,previews:[]}]};
describe('map places',()=>{
 it('reads places whose counts add up to the located total, and when the first one leaves the map',()=>{
  expect(parseDiscovery(base,true).mapPoints).toHaveLength(2);
  expect(parseDiscovery({...base,mapPointsUntil:'2026-12-11T00:00:00.000Z'},true).mapPointsUntil).toBe('2026-12-11T00:00:00.000Z');
  expect(parseDiscovery({...base,mapPointsUntil:null},true).mapPointsUntil).toBeNull();
 });
 it.each([
  ['a count that does not add up',{mapPoints:[{coordinates:[120.68,24.15],count:2,previews:[]}]}],
  ['a repeated place',{mapPoints:[{coordinates:[120.68,24.15],count:2,previews:[]},{coordinates:[120.68,24.15],count:1,previews:[]}]}],
  ['a place without products',{mapTotals:{located:3,unmapped:2},mapPoints:[{coordinates:[120.68,24.15],count:3,previews:[]},{coordinates:[121.5,25.05],count:0,previews:[]}]}],
  ['four previews',{mapPoints:[{coordinates:[120.68,24.15],count:3,previews:['a','b','c','d']}]}],
  ['no places at all',{mapPoints:undefined}],
  ['an end time that is not a time',{mapPointsUntil:'soon'}],
 ])('refuses %s',(_name,patch)=>{expect(()=>parseDiscovery({...base,...patch},true)).toThrow('Invalid map result places');});
 it('reads one stack 60 at a time inside the searched area; the whole map asks for one product',()=>{
  const whole=new URLSearchParams(discoveryRequest(defaultDiscovery,'',{bbox:[120,22,121,24]}).split('?')[1]);
  expect(whole.get('limit')).toBe('1');expect(whole.has('at')).toBe(false);
  const stack=new URLSearchParams(discoveryRequest(defaultDiscovery,'c1',{bbox:[120,22,121,24],at:[[120.68,24.15],[121.5,25.05]]}).split('?')[1]);
  expect(stack.get('limit')).toBe('60');expect(stack.get('at')).toBe('120.68,24.15;121.5,25.05');expect(stack.get('bbox')).toBe('120,22,121,24');expect(stack.get('cursor')).toBe('c1');
 });
});
