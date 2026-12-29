import {cpTargets,cpFacts,validateCpOutput,cpIdentity,cpCapacity} from '../lib/discoveryCp';
import {discoveryHash,type DiscoveryProduct} from '../lib/discovery';
import {retailBinding,retailConversion,type RetailReference} from '../lib/retailPrices';
const make=(i=1,patch:Partial<DiscoveryProduct>={}):DiscoveryProduct=>{const p:DiscoveryProduct={kind:'source',id:String(i),key:'source:'+i,title:'Samsung Galaxy Buds3 全新未拆',description:'賣家標示全新，實物與庫存待確認',mainId:'electronics',subId:'audio',classificationMethod:'TITLE_RULE',price:2500,priceText:'2500',currency:'TWD',priceUnitVerified:true,thumbnailUrl:null,photos:[],county:null,district:null,condition:'NEW',sourceLabel:'reference',stockStatus:'UNKNOWN',canonicalUrl:null,detailPath:'/explore',date:'2026-10-24T00:00:00Z',dateBasis:'COLLECTED',dateEarliest:null,...patch};const r:RetailReference={id:String(i),key:'retail:'+i,productKey:p.key,bindingHash:retailBinding(p),identity:cpIdentity(p)!,price:4990,currency:'TWD',priceType:'MANUFACTURER_MSRP',sourceUrl:'https://www.samsung.com/tw/',sourceTitle:'Synthetic original price reference',sourceProductTitle:'Samsung Galaxy Buds3',evidenceQuote:'Galaxy Buds3 建議售價 NT$4,990',sourcePeriod:'2025-04',checkedAt:'2026-10-24T00:00:00Z'};return{...p,retail:r};};
const copy={zh:'同型號新品原價已明示，品況以賣家標示為準。',en:'Same-model original-new price is stated; condition is seller-stated.'};
const output=(targets=cpTargets([make()]))=>targets.map(t=>({key:t.product.key,verdict:'COMPARABLE',basisKeys:[t.comparables[0].key],dimensions:{specification:25,condition:20,evidence:15},reasons:[copy],limitations:[copy]}));
test('one verified external retail reference is sufficient; on-site peers never form a price baseline',()=>{expect(cpTargets([make()])).toHaveLength(1);const noRef={...make(),retail:undefined};expect(cpTargets([noRef,{...noRef,id:'2',key:'source:2'}])).toEqual([]);expect(cpTargets([make()])[0].comparables.map(x=>x.key)).toEqual(['retail:1']);});
test('calculates price points itself and records exact original-price provenance',()=>{const t=cpTargets([make()]),r=validateCpOutput(output(t),t,'synthetic-model');expect(r['source:1']).toMatchObject({policyVersion:3,score:80,confidence:'MEDIUM',conversion:{originalPrice:4990,priceRatio:5,savingsPercent:49.9,pricePoints:20},productHash:discoveryHash(cpFacts(make()))});expect(r['source:1'].retail.sourceUrl).toBe('https://www.samsung.com/tw/');});
test('rejects invented evidence and AI-invented price scores',()=>{const t=cpTargets([make()]);const bad=output(t);bad[0].basisKeys=['source:another-item'];expect(()=>validateCpOutput(bad,t,'m')).toThrow();const d=output(t);(d[0].dimensions as any).price=40;expect(()=>validateCpOutput(d,t,'m')).toThrow();const high=output(t);high[0].dimensions.condition=100;expect(()=>validateCpOutput(high,t,'m')).toThrow();expect(()=>validateCpOutput([],t,'m')).toThrow();});
test('keeps uncertain comparisons unscored while retaining transparent price arithmetic',()=>{const t=cpTargets([make()]),raw=output(t).map(r=>({...r,verdict:'INSUFFICIENT',dimensions:null}));expect(validateCpOutput(raw,t,'m')['source:1']).toMatchObject({score:null,confidence:'LOW',conversion:{originalPrice:4990}});});
test.each([{price:null},{currency:'USD'},{priceUnitVerified:false},{condition:'UNKNOWN'},{cpAllowed:false},{title:'Samsung Galaxy Buds3 故障零件機'},{title:'三星風格耳機（非正品）'}])('requires supported price, condition, permission and usable product %p',patch=>expect(cpTargets([make(1,patch)])).toEqual([]));
test('binds variant and bundle identity; does not price Pro as base or bare monitor as a kit',()=>{expect(cpIdentity(make())).not.toBe(cpIdentity(make(2,{title:'Samsung Galaxy Buds3 Pro'})));const base=make(1,{title:'Samsung S43FM703UC 螢幕',subId:'monitors'}),kit=make(1,{title:'Samsung S43FM703UC FollowMe Pro 移動式螢幕組',subId:'monitors'});expect(cpIdentity(base)).not.toBe(cpIdentity(kit));expect(cpTargets([{...kit,retail:base.retail}])).toEqual([]);});
test('does not need to research original price again for an asking-price change, but invalidates changed model bindings',()=>{const p=make();expect(retailBinding({...p,price:2000})).toBe(retailBinding(p));expect(cpTargets([{...p,title:'Samsung Galaxy Buds3 Pro'}])).toEqual([]);expect(retailConversion(6000,4990).pricePoints).toBe(0);expect(retailConversion(6000,4990).savingsPercent).toBeLessThan(0);});

test('does not block a model-verified retail-backed watch solely because categorization is miscellaneous',()=>{const p=make(1,{title:'SEIKO SRPB41J1 全新',mainId:'other',subId:'misc'});expect(cpTargets([p])).toHaveLength(1);});

test('exposes a 100-product worklist without enlarging the provider microbatch',()=>{
 const products=Array.from({length:100},(_,i)=>make(i));
 expect(cpTargets(products)).toHaveLength(12);
 expect(cpTargets(products,new Set(),100)).toHaveLength(100);
});
test('daily capacity is bounded, configurable, and sufficient for the intended backfill volume',()=>{
 const old=process.env.DISCOVERY_CP_DAILY_BATCH_CAP;
 try {
  delete process.env.DISCOVERY_CP_DAILY_BATCH_CAP;
  expect(cpCapacity()).toMatchObject({dailyBatchCap:1000,maximumProductsPerDay:12000,batchSize:12});
  process.env.DISCOVERY_CP_DAILY_BATCH_CAP='600';expect(cpCapacity().dailyBatchCap).toBe(600);
  for(const bad of ['0','2001','abc','1.5','-1']){process.env.DISCOVERY_CP_DAILY_BATCH_CAP=bad;expect(()=>cpCapacity()).toThrow('CP_CAPACITY_CONFIGURATION_INVALID');}
 } finally { if(old===undefined)delete process.env.DISCOVERY_CP_DAILY_BATCH_CAP;else process.env.DISCOVERY_CP_DAILY_BATCH_CAP=old; }
});

test('an INSUFFICIENT verdict with a filled-in dimensions object is still unscored, not a failed batch',()=>{const t=cpTargets([make()]),raw=output(t).map(r=>({...r,verdict:'INSUFFICIENT',dimensions:{specification:0,condition:0,evidence:0}}));const r=validateCpOutput(raw,t,'m')['source:1'];expect(r.score).toBeNull();expect(r.dimensions).toBeNull();expect(r.confidence).toBe('LOW');const bad=output(t).map(r=>({...r,verdict:'INSUFFICIENT',dimensions:'none'}));expect(()=>validateCpOutput(bad,t,'m')).toThrow();});

// 2026-12-29: the model put the retail reference's key where the product's belongs in 11 of 11 answers, and every
// batch was thrown away: the products stayed without a High CP score and the pipeline saw 503.
test('an answer named after the target\'s own retail reference still scores that product',()=>{
 const t=cpTargets([make(1),make(2)]),raw=output(t).map((r,i)=>({...r,key:t[i].comparables[0].key}));
 expect(new Set(raw.map(r=>r.key)).size).toBe(2);
 const r=validateCpOutput(raw.reverse(),t,'m');
 expect(Object.keys(r).sort()).toEqual(['source:1','source:2']);
 for(const x of t)expect(r[x.product.key].basis[0].key).toBe(x.comparables[0].key);
});
test.each([['UNKNOWN_KEY',{key:'source:another'}],['VERDICT',{verdict:'MAYBE'}],['BASIS_KEYS',{basisKeys:['retail:another']}],['COPY',{reasons:[]}],['DIMENSIONS',{dimensions:{specification:26,condition:20,evidence:15}}]])('names the broken rule %s',(rule,patch)=>{
 const t=cpTargets([make()]);let error:any;try{validateCpOutput(output(t).map(r=>({...r,...patch})),t,'m');}catch(e){error=e;}
 expect(error).toMatchObject({code:'CP_INVALID_EVALUATION',status:503,rule});
});
test('two answers for one product are refused, also when one uses the reference key',()=>{
 const t=cpTargets([make(1),make(2)]),raw=output(t);raw[1]={...raw[0],key:t[0].comparables[0].key};
 expect(()=>validateCpOutput(raw,t,'m')).toThrow();
});
