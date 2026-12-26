import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {expect,it} from 'vitest';
const read=(name:string)=>readFileSync(join(process.cwd(),'src/pages',name),'utf8');

// A one-line name used to sit in the middle of a shorter box than a two-line one, so the price and the
// source link of neighbouring cards started a few pixels apart.
it('gives every product name two lines, written from the top',()=>{
  const css=read('exploreDiscovery.css');
  expect(css).toMatch(/\.explore-discovery \.discovery-card \.discovery-product-title\{min-height:3em\}/);
  expect(css).toMatch(/\.discovery-product-title\{font-size:16px;line-height:1\.5\}/);
  expect(css).toMatch(/\.discovery-product-title\{display:flex;align-items:flex-start;/);
  expect(css).toMatch(/\.discovery-product-title>span\{display:-webkit-box;-webkit-line-clamp:2;/);
  expect(read('ExploreDiscoveryPage.tsx')).toMatch(/className="discovery-product-title"[^\n]*?><span>\{p\.title\}<\/span><\/button>/);
});
