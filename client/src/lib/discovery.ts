import {parsePublicMapLocation,type PublicMapLocation} from './discoveryMapLayout';
import {getDisplayLocale} from '../utils/localization';
import {saysNew} from './plainlyNew';
import {listingArea} from './listingArea';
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
// 每件 + an optional currency sign + one amount + an optional 元／塊, not followed by anything that makes it a range, one of
// several prices, a starting price or not a selling price (每件80至200元, 每件80元或100元, 每件80元起, 每件100元有找, 每件60元運費).
const PER_ITEM_PRICE=/每件\s*(?:(NT\$?|\$|＄)\s*)?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(元|塊)?(?!\s*(?:元|塊|[\d,.]|至|到|或|和|~|～|〜|∼|-|－|–|—|─|ー|‐|→|[/／](?!件)|、|起|以上|以下|以內|上下|左右|不等|有找|美金|運費|訂金|折價|抵用|up|↑|\+|＋))/i;
// Any 每件 + amount, to count them: a title with two or more (上衣每件80元 褲子每件120元) has no single per-item price.
const PER_ITEM_ANY=/每件\s*(?:NT\$?|\$|＄)?\s*\d/gi;
// 原價每件1200元 特價500: the per-item amount is the old price, not what the seller asks.
const NOT_SALE_PRICE=/(?:原價|定價|市價|專櫃|官網|原本)\s*每件/;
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
    // one of several prices, a starting price, an old price or not a price at all (每件80至200元, 每件300元起, 每件5折, 每件3入,
    // 上衣每件80元 褲子每件120元, 原價每件1200元 stay 未標價). 每件 amounts of 10,000 and more are left out too: 每件50,100元 is two prices.
    const title=p.title??'',m=title.match(PER_ITEM_PRICE),value=m?Number(m[2].replace(/,/g,'')):0;
    const single=(title.match(PER_ITEM_ANY)??[]).length===1&&!NOT_SALE_PRICE.test(title);
    if(m&&single&&(m[1]||m[3])&&value>0&&value<10000){const amount='NT$ '+new Intl.NumberFormat(locale,{maximumFractionDigits:2}).format(value);return zh?`每件 ${amount}`:`${amount} each`;}
  }
  return p.priceText||unstated;
}
/** A product's condition as lists and detail show it. A name that plainly says 全新, or a public source whose
 *  description opens with it, is shown as 全新 like a recorded NEW:
 *  both are the seller's own word, and the 全新 filter finds both. Any doubt stays 狀況待確認 (see plainlyNew.ts), because a
 *  wrong 全新 is worse. A recorded NEW/USED always wins over the title. The stored data is untouched. */
export function productCondition(p:Pick<DiscoveryProduct,'condition'|'title'>&Partial<Pick<DiscoveryProduct,'kind'|'description'>>){
  const zh=getDisplayLocale().startsWith('zh');
  if(p.condition==='USED')return zh?'二手':'Used';
  if(p.condition==='NEW'||saysNew(p))return zh?'全新':'New';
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
  const items=v.items.map(p=>p.kind==='listing'&&p.county&&p.district?{...p,...listingArea({county:p.county,district:p.district})}:p);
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
    return {...v,items:items.map(p=>({...p,mapLocation:parsePublicMapLocation(p.mapLocation)}))};
  }
  return {...v,items};
}
