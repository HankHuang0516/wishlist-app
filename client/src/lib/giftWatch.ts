// 贈物通知: the 贈物專區 types a signed-in person follows (server/src/lib/giftWatch.ts). New gifts of those types are told
// by an app push (and, when asked for, an email to a verified address).
import {api} from './marketplaceApi';
// The zone's types are the product main categories (server discoveryCatalog.ts giftTypes, in the same order).
export const GIFT_ZONE='gifts';
export const GIFT_TYPES:{id:string;label:string;en:string}[]=[
  {id:'electronics',label:'3C數位',en:'Electronics'},{id:'appliances',label:'家電',en:'Appliances'},{id:'home',label:'家具家居',en:'Home'},
  {id:'fashion',label:'服飾配件',en:'Fashion'},{id:'kids',label:'親子育兒',en:'Baby & kids'},{id:'outdoors',label:'運動戶外',en:'Sports & outdoors'},
  {id:'books',label:'書籍文具',en:'Books & stationery'},{id:'collectibles',label:'興趣收藏',en:'Hobbies'},{id:'beauty',label:'美妝保養',en:'Beauty'},
  {id:'pets',label:'寵物生活',en:'Pets'},{id:'other',label:'其他商品',en:'Other'}];
export type GiftWatch={types:string[];email:boolean;emailAvailable:boolean;pushDevices:number;updatedAt:string|null};
export function parseGiftWatch(value:unknown):GiftWatch{
  const v=value as GiftWatch,ids=GIFT_TYPES.map(t=>t.id);
  if(!v||typeof v!=='object'||!Array.isArray(v.types)||v.types.some(t=>!ids.includes(t))||typeof v.email!=='boolean'||typeof v.emailAvailable!=='boolean'||!Number.isSafeInteger(v.pushDevices)||v.pushDevices<0||(v.updatedAt!==null&&typeof v.updatedAt!=='string'))throw Error('Invalid gift notice settings');
  return {types:ids.filter(id=>v.types.includes(id)),email:v.email,emailAvailable:v.emailAvailable,pushDevices:v.pushDevices,updatedAt:v.updatedAt};
}
export const readGiftWatch=(token:string)=>api<unknown>(token,'/notifications/gift-watch').then(parseGiftWatch);
export const saveGiftWatch=(token:string,types:string[],email:boolean)=>api<unknown>(token,'/notifications/gift-watch',{method:'PUT',body:JSON.stringify({types,email})}).then(parseGiftWatch);
