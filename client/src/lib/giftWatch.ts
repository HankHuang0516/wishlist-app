// 贈物通知 and 新贈物自動代問: the 贈物專區 kinds a signed-in person follows (server/src/lib/giftWatch.ts, giftRound.ts).
// New gifts of those kinds are told by an app push (and, when asked for, an email to a verified address); with auto-ask on,
// Wishlist asks the giver for them right away, in its own words for everyone (Hank 2026-11-30).
import {useCallback,useEffect,useRef,useState} from 'react';
import {api,ApiFailure} from './marketplaceApi';
import {getDisplayLocale} from '../utils/localization';
const say=(zh:string,en:string)=>getDisplayLocale().startsWith('zh')?zh:en;
// The zone's kinds are the product main categories (server discoveryCatalog.ts giftTypes, in the same order).
export const GIFT_ZONE='gifts';
export const GIFT_TYPES:{id:string;label:string;en:string}[]=[
  {id:'electronics',label:'3C數位',en:'Electronics'},{id:'appliances',label:'家電',en:'Appliances'},{id:'home',label:'家具家居',en:'Home'},
  {id:'fashion',label:'服飾配件',en:'Fashion'},{id:'kids',label:'親子育兒',en:'Baby & kids'},{id:'outdoors',label:'運動戶外',en:'Sports & outdoors'},
  {id:'books',label:'書籍文具',en:'Books & stationery'},{id:'collectibles',label:'興趣收藏',en:'Hobbies'},{id:'beauty',label:'美妝保養',en:'Beauty'},
  {id:'pets',label:'寵物生活',en:'Pets'},{id:'other',label:'其他商品',en:'Other'}];
// New gifts are asked about without a limit and without using the inquiry allowance (Hank 2026-11-30:「贈物代問應該限制要
// 拔除變成無限制」); the answer (?v=2) is exactly these six fields.
export type GiftWatch={types:string[];email:boolean;emailAvailable:boolean;pushDevices:number;updatedAt:string|null;autoAsk:boolean};
export type GiftWatchDraft=Pick<GiftWatch,'types'|'email'|'autoAsk'>;
const FIELDS=['autoAsk','email','emailAvailable','pushDevices','types','updatedAt'];
export function parseGiftWatch(value:unknown):GiftWatch{
  const v=value as GiftWatch,ids=GIFT_TYPES.map(t=>t.id);
  if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join()!==FIELDS.join()||!Array.isArray(v.types)||v.types.some(t=>!ids.includes(t))||typeof v.email!=='boolean'||typeof v.emailAvailable!=='boolean'
    ||!Number.isSafeInteger(v.pushDevices)||v.pushDevices<0||(v.updatedAt!==null&&typeof v.updatedAt!=='string')||typeof v.autoAsk!=='boolean')throw Error('Invalid gift notice settings');
  return {types:ids.filter(id=>v.types.includes(id)),email:v.email,emailAvailable:v.emailAvailable,pushDevices:v.pushDevices,updatedAt:v.updatedAt,autoAsk:v.autoAsk};
}
const PATH='/notifications/gift-watch?v=2';
export const readGiftWatch=(token:string)=>api<unknown>(token,PATH).then(parseGiftWatch);
export const saveGiftWatch=(token:string,draft:GiftWatchDraft)=>api<unknown>(token,PATH,{method:'PUT',body:JSON.stringify({types:GIFT_TYPES.map(t=>t.id).filter(id=>draft.types.includes(id)),email:draft.email,autoAsk:draft.autoAsk})}).then(parseGiftWatch);
export const giftKindsLabel=(types:string[])=>types.map(id=>{const t=GIFT_TYPES.find(g=>g.id===id)!;return say(t.label,t.en);}).join(say('、',', '));
/** The line a buyer's room shows for its place in a gift's round (server giftView). */
export function giftRoundLine(g:{status:string;entrants:number|null}){
  return g.status==='WON'?say('你抽中了！請看贈送者的回覆，盡快聯絡取件。','You were drawn! Read the giver’s reply and arrange the pickup soon.')
    :g.status==='NOT_DRAWN'?say(`這次沒抽中（共 ${g.entrants} 人排隊）。`,`Not drawn this time (${g.entrants} in the queue).`)
    :g.status==='QUEUED_AFTER_DRAW'?say('已有人排隊，這次沒有幫你代問。','Others were already queued; nothing was asked for you.')
    :say(`已排隊，贈送者答應給之後會抽籤${g.entrants?`（共 ${g.entrants} 人）`:''}。`,`Queued. Once the giver agrees, one person is drawn${g.entrants?` (${g.entrants} in the queue)`:''}.`);
}

// Reading and saving without asking anyone to try again (Hank's design rule): a failed read is read again by itself,
// waiting longer each time (up to 30 s); a failed save is sent again the same way, since saving the same choice twice is
// harmless. Only a refused choice (400) or an ended sign-in (401) stops and says what to do.
const wait=(n:number)=>Math.min(30_000,2000*2**n);
export function useGiftWatch(token:string,preset?:string){
  const [saved,setSaved]=useState<GiftWatch|null>(null),[draft,setDraft]=useState<GiftWatchDraft|null>(null);
  const [reading,setReading]=useState<'first'|'again'|null>('first'),[saving,setSaving]=useState<'first'|'again'|null>(null),[notice,setNotice]=useState(''),[refused,setRefused]=useState('');
  const timer=useRef<number|undefined>(undefined),live=useRef(true);
  useEffect(()=>{live.current=true;let n=0;
    const read=()=>readGiftWatch(token).then(w=>{if(!live.current)return;setSaved(w);setReading(null);setDraft({types:!w.types.length&&preset&&GIFT_TYPES.some(t=>t.id===preset)?[preset]:w.types,email:w.email,autoAsk:w.autoAsk});})
      .catch(e=>{if(!live.current)return;if(e instanceof ApiFailure&&e.status===401){setReading(null);setRefused(say('登入已過期，請重新登入。','Your sign-in has ended. Please sign in again.'));return;}setReading('again');timer.current=window.setTimeout(read,wait(n++));});
    void read();return()=>{live.current=false;window.clearTimeout(timer.current);};},[token]);
  const save=useCallback((next:GiftWatchDraft)=>{let n=0;setNotice('');setRefused('');setSaving('first');
    const send=()=>saveGiftWatch(token,next).then(w=>{if(!live.current)return;setSaved(w);setDraft({types:w.types,email:w.email,autoAsk:w.autoAsk});setSaving(null);
        setNotice(w.types.length?say('已儲存，之後有新的贈物就會通知你。','Saved. You will be told about new giveaways.'):say('已停止贈物通知。','Giveaway notices are off.'));})
      .catch(e=>{if(!live.current)return;
        if(e instanceof ApiFailure&&e.status===400){setSaving(null);setRefused(say('這個設定沒有被接受，請重新選擇類型後儲存。','This choice was not accepted. Choose the kinds again and save.'));return;}
        if(e instanceof ApiFailure&&e.status===401){setSaving(null);setRefused(say('登入已過期，請重新登入後再儲存。','Your sign-in has ended. Sign in again to save.'));return;}
        setSaving('again');timer.current=window.setTimeout(send,wait(n++));});
    void send();},[token]);
  const changed=!!saved&&!!draft&&(draft.email!==saved.email||draft.types.join()!==saved.types.join()||draft.autoAsk!==saved.autoAsk);
  return {saved,draft,setDraft,reading,saving,notice,refused,changed,save};
}
