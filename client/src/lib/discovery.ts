import {parsePublicMapLocation,type PublicMapLocation} from './discoveryMapLayout';
import {getDisplayLocale} from '../utils/localization';
export type RetailPriceReference={price:number;priceType:'MANUFACTURER_MSRP'|'RETAIL_REGULAR';sourceUrl:string;sourceTitle:string;sourceProductTitle?:string;sourcePeriod:string|null;checkedAt:string};
export type RetailConversion={originalPrice:number;priceRatio:number;savingsPercent:number;pricePoints:number};
export type DiscoveryProduct = {
  kind:'listing'|'source'|'external'; id:string; key:string; title:string; description:string;
  mainId:string; subId:string; classificationMethod:string;
  price:number|null; priceText:string; currency:string|null; priceUnitVerified:boolean;
  thumbnailUrl:string|null; photos:{id:string;url:string;thumbnailUrl:string}[];
  county:string|null; district:string|null; condition:string; sourceLabel:string; stockStatus:string;
  canonicalUrl:string|null; scamCaseUrl?:string|null; detailPath:string; date:string; dateBasis:'PUBLISHED'|'SOURCE_POST_RANGE'|'COLLECTED'; dateEarliest:string|null;
  match?:{wishItemId:number;reasons:('NAME'|'BUDGET')[];score:number};
  mapLocation?:PublicMapLocation|null;
  retail?:RetailPriceReference;
  cp?:{retail?:RetailPriceReference;conversion?:RetailConversion;score:number|null;confidence:string;reasons:{zh:string;en:string}[];limitations:{zh:string;en:string}[];basis:{key:string;hash:string}[];model:string;evaluatedAt:string;dimensions:{price:number;specification:number;condition:number;evidence:number}|null};
};
export type DiscoveryCategory={id:string;label:string;en:string;icon:string;count:number;children:{id:string;label:string;en:string;count:number;thumbnailUrl:string|null}[]};
// A place on the map with how many products of the result it holds and up to three of their thumbnails.
export type DiscoveryMapPoint={coordinates:[number,number];count:number;previews:string[]};
// The most places one stack may ask for (the server refuses more).
export const MAP_STACK_POINTS=200;
export type DiscoveryPage={items:DiscoveryProduct[];categories:DiscoveryCategory[];nextCursor:string|null;snapshot:string;total:number;counts:{listing:number;source:number;external:number};counties:string[];complete:true;generatedAt:string;unknownPriceExcluded:boolean;mapTotals?:{located:number;unmapped:number};mapPoints?:DiscoveryMapPoint[];mapPointsUntil?:string|null;cpStatus?:{evaluated:number;scored:number;pending:number;providerConfigured:boolean;threshold:number;assessments?:{retail?:RetailPriceReference;conversion?:RetailConversion;key:string;title:string;score:number|null;reasons:{zh:string;en:string}[];evaluatedAt:string}[]}};
// 每件 + an optional currency sign + one amount + an optional 元／塊, not followed by another number, a range mark, 起 or 以上.
const PER_ITEM_PRICE=/每件\s*(?:(NT\$?|\$|＄)\s*)?(\d[\d,]*(?:\.\d+)?)\s*(元|塊)?(?!\s*(?:元|塊|[\d,.]|至|到|~|～|-|－|–|—|起|以上|上下|左右|不等))/;
// The title does not plainly say 全新: a qualifier or a negation sits right before it (幾乎全新, 近全新, 準全新, 類全新, 99%全新,
// 九成全新, 非全新, 不是全新, 跟全新一樣), or it also says N成新／近新／極新／95新／二手／中古 (近全新主機 附全新配件, 全新近新整批:
// the product itself, or part of the lot, is not new).
const NOT_PLAINLY_NEW=/(?:幾乎|幾近|接近|將近|近乎|並非|不是|不算|[近準類約像似如同跟和與半非不成%％])\s*全新|全新度|成新|近新|極新|(?:^|\D)9[05-9]新|二手|中古/;
// 全新 that is only two neighbouring characters of other words: 完全新手, 安全新款, 全新竹, 全新北市 (but 全新北歐風 is 全新).
const NEW_INSIDE_OTHER_WORDS=/[完安健]全新|全新(?:竹|莊|營|北(?!歐))/g;
/** A product's price as every list and detail shows it: 免費贈送 for a giveaway (a price of 0, in 贈物專區), the amount in
 *  NT$, or the source's own words; `unstated` when there are none. */
export function productPrice(p:Pick<DiscoveryProduct,'price'|'currency'|'priceText'>&{title?:string},unstated=''){
  const locale=getDisplayLocale(),zh=locale.startsWith('zh');
  if(p.price===0)return zh?'免費贈送':'Free';
  if(p.price!==null&&p.currency==='TWD')return 'NT$ '+new Intl.NumberFormat(locale,{maximumFractionDigits:2}).format(p.price);
  // Display only (#1027): no structured price and the source said 未標價 (or nothing), but the title itself states a
  // per-item price (每件300元) — show that instead of 未標價. The stored data is untouched.
  if(p.price===null&&(!p.priceText||p.priceText==='未標價')){
    // Only a plain single amount counts: it needs a currency sign or 元／塊, and nothing after it that makes it a range,
    // a starting price or not a price at all (每件80至200元, 每件300元起, 每件5折, 每件3入 stay 未標價).
    const m=p.title?.match(PER_ITEM_PRICE),value=m?Number(m[2].replace(/,/g,'')):0;
    if(m&&(m[1]||m[3])&&value>0){const amount='NT$ '+new Intl.NumberFormat(locale,{maximumFractionDigits:2}).format(value);return zh?`每件 ${amount}`:`${amount} each`;}
  }
  return p.priceText||unstated;
}
/** A product's condition as lists and detail show it. Display only (#1027): when the structured condition is unknown
 *  but the title plainly says 全新, show 全新（賣家說的） instead of 狀況待確認. A wrong 全新 is worse than 狀況待確認, so any
 *  doubt keeps 狀況待確認: a qualifier or negation before 全新, N成新／二手／中古 anywhere in the title, or 全新 that is part
 *  of other words. A known NEW/USED always wins over the title. The stored data is untouched. */
export function productCondition(p:Pick<DiscoveryProduct,'condition'|'title'>){
  const zh=getDisplayLocale().startsWith('zh');
  if(p.condition==='NEW')return zh?'全新':'New';
  if(p.condition==='USED')return zh?'二手':'Used';
  const title=p.title??'';
  if(!NOT_PLAINLY_NEW.test(title)&&title.replace(NEW_INSIDE_OTHER_WORDS,'').includes('全新'))return zh?'全新（賣家說的）':'New (seller says)';
  return zh?'狀況待確認':'Condition unconfirmed';
}
export type DiscoveryFilters={q:string;main:string;sub:string;source:string;condition:string;county:string;min:string;max:string;sort:string;feed:string;display:string;mode:'list'|'map'};
// Orders the server can read a list in (server/src/lib/discovery.ts DISCOVERY_SORTS). The retail ones compare the asking
// price with the reference price; products without that comparison come after every product that has one.
export const RETAIL_SORTS=['retail-ratio-asc','retail-ratio-desc','retail-savings-desc'];
export const isRetailSort=(sort:string)=>RETAIL_SORTS.includes(sort);
const SORTS=['newest','price-asc','price-desc','recommended','cp',...RETAIL_SORTS];
export const defaultDiscovery:DiscoveryFilters={q:'',main:'',sub:'',source:'all',condition:'',county:'',min:'',max:'',sort:'newest',feed:'latest',display:'grid',mode:'list'};
// Defined once, next to the script that fetches a page's code before the page exists, so the two cannot disagree.
export {isLegacyExplore, catalogDetailRedirect} from '../firstScreen/boot';
export function readDiscovery(search:string):DiscoveryFilters{
  const p=new URLSearchParams(search), r={...defaultDiscovery};
  for(const k of Object.keys(r) as (keyof DiscoveryFilters)[])if(p.has(k)){if(k==='mode')r.mode=p.get(k)==='map'?'map':'list';else r[k]=p.get(k)!;}
  if(!['latest','for-you','cp'].includes(r.feed))r.feed='latest';
  if(!['grid','list'].includes(r.display))r.display='grid';
  if(!['list','map'].includes(r.mode))r.mode='list';
  if(!p.has('sort'))r.sort=r.feed==='for-you'?'recommended':r.feed==='cp'?'cp':'newest';
  if(!SORTS.includes(r.sort)||r.sort==='recommended'&&r.feed!=='for-you'||r.sort==='cp'&&r.feed!=='cp')r.sort='newest';
  return r;
}
export function discoverySearch(f:DiscoveryFilters){const p=new URLSearchParams();for(const k of Object.keys(f) as (keyof DiscoveryFilters)[])if(f[k]&&f[k]!==defaultDiscovery[k])p.set(k,f[k]);return p;}
// A map read: the whole result's places and counts (mapPoints) come with one product; at reads one stack's products, 60 at a time.
export function discoveryRequest(f:DiscoveryFilters,cursor='',map?:{bbox?:[number,number,number,number];at?:[number,number][]}){
  const p=discoverySearch(f);p.delete('display');p.delete('feed');
  p.delete('mode');if(map){p.set('presentation','map');p.set('limit',map.at?'60':'1');if(map.bbox)p.set('bbox',map.bbox.map(n=>Number(n.toFixed(8))).join(','));if(map.at)p.set('at',map.at.map(c=>c.map(String).join(',')).join(';'));}
  if(cursor)p.set('cursor',cursor);return '/discovery'+(f.feed==='for-you'?'/for-you':f.feed==='cp'?'/cp':'')+'?'+p;
}
export function parseDiscovery(value:unknown,mapPresentation=false):DiscoveryPage{
  const v=value as DiscoveryPage;
  if(!v||v.complete!==true||!Array.isArray(v.items)||!Array.isArray(v.categories)||!Array.isArray(v.counties)||!Number.isSafeInteger(v.total)||v.total<0||!v.counts||Object.values(v.counts).some(x=>!Number.isSafeInteger(x)||x<0)||v.items.some(p=>!['listing','source','external'].includes(p.kind)||typeof p.id!=='string'||p.key!==p.kind+':'+p.id||typeof p.title!=='string'||!Array.isArray(p.photos)||p.price!==null&&(!Number.isFinite(p.price)||p.price<0)))throw Error('Invalid discovery response');
  if(mapPresentation||v.mapTotals!==undefined){
    const m=v.mapTotals;
    if(!m||!Number.isSafeInteger(m.located)||m.located<0||!Number.isSafeInteger(m.unmapped)||m.unmapped<0||m.located+m.unmapped!==v.total||
      Object.values(v.counts).reduce((n,c)=>n+c,0)!==v.total||new Set(v.items.map(p=>p.key)).size!==v.items.length||v.items.length>v.total)throw Error('Invalid map result counts');
    const points=v.mapPoints as unknown;
    if(!Array.isArray(points)||points.some(p=>!p||typeof p!=='object'||!Array.isArray(p.coordinates)||p.coordinates.length!==2||p.coordinates.some((n:unknown)=>typeof n!=='number'||!Number.isFinite(n))||
      !Number.isSafeInteger(p.count)||p.count<1||!Array.isArray(p.previews)||p.previews.length>3||p.previews.some((u:unknown)=>typeof u!=='string'))||
      new Set(points.map(p=>p.coordinates.join(','))).size!==points.length||points.reduce((n,p)=>n+p.count,0)!==m.located)throw Error('Invalid map result places');
    // When the first place shown leaves the map (its display consent ends); the map reads its places again then.
    if(v.mapPointsUntil!=null&&(typeof v.mapPointsUntil!=='string'||!Number.isFinite(Date.parse(v.mapPointsUntil))))throw Error('Invalid map result places');
    return {...v,items:v.items.map(p=>({...p,mapLocation:parsePublicMapLocation(p.mapLocation)}))};
  }
  return v;
}
