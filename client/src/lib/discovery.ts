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
// 每件 + an optional currency sign + one amount + an optional 元／塊, not followed by anything that makes it a range, one of
// several prices, a starting price or not a selling price (每件80至200元, 每件80元或100元, 每件80元起, 每件100元有找, 每件60元運費).
const PER_ITEM_PRICE=/每件\s*(?:(NT\$?|\$|＄)\s*)?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(元|塊)?(?!\s*(?:元|塊|[\d,.]|至|到|或|和|~|～|〜|∼|-|－|–|—|─|ー|‐|→|[/／](?!件)|、|起|以上|以下|以內|上下|左右|不等|有找|美金|運費|訂金|折價|抵用|up|↑|\+|＋))/i;
// Any 每件 + amount, to count them: a title with two or more (上衣每件80元 褲子每件120元) has no single per-item price.
const PER_ITEM_ANY=/每件\s*(?:NT\$?|\$|＄)?\s*\d/gi;
// 原價每件1200元 特價500: the per-item amount is the old price, not what the seller asks.
const NOT_SALE_PRICE=/(?:原價|定價|市價|專櫃|官網|原本)\s*每件/;
// The title does not plainly say the product itself is 全新. Showing 狀況待確認 for a product that is new only misses a
// label; showing 全新 for one that is not misleads a buyer — so every doubtful wording counts as not plainly new:
const NOT_PLAINLY_NEW=new RegExp([
  // a qualifier or a negation before 全新, with at most one filler word between (幾乎全新, 幾乎是全新, 準全新, 99%全新, 非全新)
  '(?:幾乎|几乎|幾近|接近|將近|近乎|並非|不是|不算|差不多|快要|彷彿|堪稱|媲美|[近準准類类約像似如同跟和與半非不成算趴%％~～])\\s*(?:是|都|於|完全)?\\s*全新',
  // 全新 describes an accessory, a part or a free gift, not the product (附全新電池, 更換全新電池, 已換全新馬達芯, （送全新零錢包）)
  '(?:附贈|附送|加贈|加送|另贈|另送|再送|還送|[附含換配])[^\\s，,、；;。（）()｜|／/]{0,6}全新|[（(]\\s*[贈送][^\\s，,、；;。（）()｜|／/]{0,6}全新',
  // a lot that mixes new and used (全新與使用過各1捆)
  '全新\\s*(?:與|和|跟|及|或|、|&|＆|\\+|＋|/|／)\\s*(?:使用過|用過|二手|舊|近全新)|部分全新|有全新也有',
  // the edition or the title of a book, not its condition (全新增訂版, 遇見全新的自己)
  '全新(?:增訂|修訂|編寫|改版|版)|的全新|全新的[^\\s!！]',
  // only some of the lot is new (1-23冊（13-23全新）, 一全新一拆封), or N new parts come with it (濾水壺＋4顆全新濾芯, 贈全新爪套)
  '\\d\\s*[-–~～至到]\\s*\\d+\\s*冊?\\s*全新|[一1]\\s*全新\\s*[一1]',
  '[\\d一二兩三四五六七八九十幾]\\s*[個件顆組本冊雙張支條隻台入片包瓶罐盒]\\s*全新(?=[^\\s，,、；;。（）()｜|／/!！])',
  '(?:^|[\\s，,、；;。｜|／/])[贈送][^\\s，,、；;。（）()｜|／/]{0,6}全新',
  // another wording already says it is not new (近全新主機 附全新配件, 全新近新整批, 故障 … 附全新電池, 使用約2年)
  '全新度|成新|近新|極新|很新|整新|福利品|二手|(?:^|\\D)2手(?![機把錶])|中古|故障|使用過|用過|穿過|試用|使用痕跡|使用約|已使用|舊的|like\\s*new',
  '(?:^|\\D)[5-9]\\d(?:\\.\\d)?新(?![機款])|成\\d全新|[一二三四五六七八九]成[一二三四五六七八九半]?新|\\d成\\d?新|[九八七][五〇零]新',
].join('|'),'i');
// 全新 that is only two neighbouring characters of other words: 完全新手, 安全新款, 齊全新手, 保全新制服, 全新竹, 全新北市
// (but 全新北歐風 is 全新).
const NEW_INSIDE_OTHER_WORDS=/[完安健齊保]全新|全新(?:竹|莊|營|北(?!歐))/g;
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
