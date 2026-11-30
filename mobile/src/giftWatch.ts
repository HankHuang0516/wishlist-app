import {ApiError,createApi} from './api';
import {uuid} from './listingForm';
// 贈物通知 (server giftWatch.ts): the followed kinds of 贈物專區 (main category `gifts`, whose sub-categories are the product
// main categories), an optional email, and 新贈物自動代問. GET/PUT /api/notifications/gift-watch; the PUT replaces everything.
export const GIFT_ZONE='gifts';
export const GIFT_TYPES=[['electronics','3C數位'],['appliances','家電'],['home','家具家居'],['fashion','服飾配件'],['kids','親子育兒'],['outdoors','運動戶外'],['books','書籍文具'],['collectibles','興趣收藏'],['beauty','美妝保養'],['pets','寵物生活'],['other','其他商品']] as const;
export type GiftType=typeof GIFT_TYPES[number][0];
export const GIFT_ASK_MAX=100;
export const isGiftType=(v:unknown):v is GiftType=>typeof v==='string'&&GIFT_TYPES.some(([id])=>id===v);
export const giftTypeLabel=(id:GiftType)=>GIFT_TYPES.find(([key])=>key===id)![1];
export type GiftAllowance={premium:boolean;freeRemaining:number;freeWeeklyLimit:number;resetsAt:string};
export type GiftWatch={types:GiftType[];email:boolean;emailAvailable:boolean;pushDevices:number;updatedAt:string|null;autoAsk:boolean;askText:string;askPerDay:1|2|3;askedToday:number;allowance:GiftAllowance};
export type GiftWatchInput=Pick<GiftWatch,'types'|'email'|'autoAsk'|'askText'|'askPerDay'>;
export class GiftWatchDataError extends Error{}
const fail=():never=>{throw new GiftWatchDataError('Invalid gift watch');};
const object=(v:unknown,keys:string[])=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!==[...keys].sort().join(','))fail();return v as Record<string,unknown>;};
const count=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=2147483647?v:fail();
const flag=(v:unknown)=>typeof v==='boolean'?v:fail();
const date=(v:unknown)=>typeof v==='string'&&v.length<=64&&Number.isFinite(Date.parse(v))?v:fail();
/** Characters as the server counts them (code points), after it folds whitespace into single spaces. */
export const giftAskText=(text:string)=>text.replace(/\s+/g,' ').trim();
export const giftAskLength=(text:string)=>[...giftAskText(text)].length;
const kinds=(v:unknown)=>{if(!Array.isArray(v)||v.length>GIFT_TYPES.length||v.some(t=>!isGiftType(t))||new Set(v).size!==v.length)fail();return GIFT_TYPES.map(([id])=>id).filter(id=>(v as unknown[]).includes(id));};
/** Strict: exactly the fields of the agreed answer, every one checked; anything else is not shown. */
export function parseGiftWatch(value:unknown):GiftWatch{
 const r=object(value,['types','email','emailAvailable','pushDevices','updatedAt','autoAsk','askText','askPerDay','askedToday','allowance']),a=object(r.allowance,['premium','freeRemaining','freeWeeklyLimit','resetsAt']);
 const askText=typeof r.askText==='string'&&giftAskText(r.askText)&&giftAskLength(r.askText)<=GIFT_ASK_MAX?r.askText:fail(),askPerDay=r.askPerDay===1||r.askPerDay===2||r.askPerDay===3?r.askPerDay:fail();
 const allowance={premium:flag(a.premium),freeRemaining:count(a.freeRemaining),freeWeeklyLimit:count(a.freeWeeklyLimit),resetsAt:date(a.resetsAt)};if(allowance.freeRemaining>allowance.freeWeeklyLimit)fail();
 return {types:kinds(r.types),email:flag(r.email),emailAvailable:flag(r.emailAvailable),pushDevices:count(r.pushDevices),updatedAt:r.updatedAt===null?null:date(r.updatedAt),autoAsk:flag(r.autoAsk),askText,askPerDay,askedToday:count(r.askedToday),allowance};
}
export const giftWatchInput=(w:GiftWatch):GiftWatchInput=>({types:[...w.types],email:w.email,autoAsk:w.autoAsk,askText:w.askText,askPerDay:w.askPerDay});
/** All five keys, kinds in catalogue order, the words as the server will keep them. */
export function giftWatchBody(input:GiftWatchInput){return {types:GIFT_TYPES.map(([id])=>id).filter(id=>input.types.includes(id)),email:input.email,autoAsk:input.autoAsk,askText:giftAskText(input.askText),askPerDay:input.askPerDay};}
/** What stops a save before it is sent; '' when it can be sent. Phone, LINE and link checks are the server's (400). */
export function giftAskIssue(text:string){const n=giftAskLength(text);return !n?'請填寫代問內容':n>GIFT_ASK_MAX?`代問內容最多 ${GIFT_ASK_MAX} 字`:'';}
type Api=ReturnType<typeof createApi>;
export async function readGiftWatch(api:Api,signal?:AbortSignal){return parseGiftWatch(await api<unknown>('/notifications/gift-watch',{signal}));}
export async function saveGiftWatch(api:Api,input:GiftWatchInput,signal?:AbortSignal){return parseGiftWatch(await api<unknown>('/notifications/gift-watch',{method:'PUT',body:JSON.stringify(giftWatchBody(input)),signal}));}
/** A failed read or idempotent save is done again by itself, waiting longer each time and never more than ~30 seconds. */
export const giftWatchDelay=(attempt:number,retryAfterSeconds?:number)=>Math.min(30000,Math.max(1000*2**Math.min(Math.max(attempt,0),5),(retryAfterSeconds??0)*1000));
const REJECTED='代問內容不能有電話、Email、LINE 或連結，最多 100 字';
/** stop: show the words and wait for the person; again: send the same request again by itself. */
export function giftSaveFailure(error:unknown):{kind:'stop';message:string}|{kind:'again'}{
 if(error instanceof ApiError&&error.status===400){const text=(error.detail??'').replace(/[\u0000-\u001f\u007f]/g,'').trim();return {kind:'stop',message:text&&text.length<=200?text:REJECTED};}
 if(error instanceof ApiError&&(error.status===401||error.status===403))return {kind:'stop',message:'請重新登入後再儲存'};
 return {kind:'again'};
}
export function giftAllowanceText(a:GiftAllowance){return a.premium?'尊榮版不限次數：自動代問不會用完代問額度。':`每次自動代問用掉 1 次代問額度。本週還有 ${a.freeRemaining} 次，週一 00:00 重置；尊榮版不限次數。額度用完就只通知、不代問。`;}
export function giftWatchSummary(w:Pick<GiftWatch,'types'|'autoAsk'|'askPerDay'>){return w.types.length?'已關注 '+w.types.map(giftTypeLabel).join('、')+(w.autoAsk?` · 自動代問每天 ${w.askPerDay} 件`:''):'已儲存：目前沒有關注任何贈物類型';}
/** `source:<id>` | `listing:<id>` | `external:<id>` of a gift push, or null. */
export function giftProductKey(value:unknown):{kind:'source'|'listing'|'external';id:string}|null{
 if(typeof value!=='string'||value.length>80)return null;const m=/^(source|listing|external):(.+)$/.exec(value);return m&&uuid(m[2])?{kind:m[1] as 'source'|'listing'|'external',id:m[2]}:null;
}
