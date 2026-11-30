import {useEffect,useState} from 'react';
import {Bell,Check} from 'lucide-react';
import {GIFT_TYPES,readGiftWatch,saveGiftWatch,type GiftWatch} from '../lib/giftWatch';
import {ApiFailure} from '../lib/marketplaceApi';
import {getDisplayLocale} from '../utils/localization';
const say=(zh:string,en:string)=>getDisplayLocale().startsWith('zh')?zh:en,button='min-h-11 rounded-xl border px-4 py-2 disabled:opacity-50';
// 贈物通知: choose the 贈物專區 types to follow. Saved as a whole with one button, so a half-made choice never notifies.
export default function GiftWatchControls({token,preset}:{token:string;preset?:string}){
  const [saved,setSaved]=useState<GiftWatch|null>(null),[types,setTypes]=useState<string[]>([]),[email,setEmail]=useState(false);
  const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[failed,setFailed]=useState(false),[attempt,setAttempt]=useState(0);
  useEffect(()=>{let live=true;setFailed(false);readGiftWatch(token).then(w=>{if(!live)return;setSaved(w);setEmail(w.email);setTypes(!w.types.length&&preset&&GIFT_TYPES.some(t=>t.id===preset)?[preset]:w.types);}).catch(()=>{if(live)setFailed(true);});return()=>{live=false;};},[token,attempt]);
  const changed=!!saved&&(email!==saved.email||types.join()!==saved.types.join());
  async function save(next=types){
    setBusy(true);setNotice('');
    try{const w=await saveGiftWatch(token,next,email&&!!saved?.emailAvailable&&next.length>0);setSaved(w);setTypes(w.types);setEmail(w.email);setNotice(w.types.length?say('已儲存，之後有新的贈物就會通知你。','Saved. You will be told about new giveaways.'):say('已停止贈物通知。','Giveaway notices are off.'));}
    catch(e){setNotice(e instanceof ApiFailure&&e.status===401?say('登入已過期，請重新登入後再儲存。','Your sign-in has ended. Sign in again to save.'):say('這次沒有儲存成功，請再試一次；後台的設定沒有改變。','Not saved. Try again; your saved settings are unchanged.'));}
    finally{setBusy(false);}
  }
  const toggle=(id:string)=>setTypes(t=>t.includes(id)?t.filter(x=>x!==id):GIFT_TYPES.map(g=>g.id).filter(g=>g===id||t.includes(g)));
  return <section className="gift-watch space-y-4" aria-label={say('贈物通知','Giveaway notices')}>
    <p className="text-sm leading-6 text-stone-700">{say('選擇想關注的贈物類型，贈物專區一有新的就通知你。通知會送到已開啟通知的 Wishlist App；也可以另外寄到已驗證的信箱。','Choose the kinds of giveaways to follow and we will tell you when new ones arrive, in the Wishlist app with notifications on, and by email to a verified address if you like.')}</p>
    {failed&&<div role="alert" className="space-y-2"><p className="text-sm">{say('暫時讀不到贈物通知設定。','Giveaway notice settings could not be read.')}</p><button className={button} onClick={()=>setAttempt(n=>n+1)}>{say('重新讀取','Reload')}</button></div>}
    {!saved&&!failed&&<p role="status" className="text-sm">{say('正在讀取贈物通知設定…','Reading giveaway notice settings…')}</p>}
    {saved&&<>
      <fieldset><legend className="mb-2 text-sm font-medium">{say('關注的類型','Kinds to follow')}</legend><div className="flex flex-wrap gap-2">{GIFT_TYPES.map(t=><label key={t.id} className={'inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-3 '+(types.includes(t.id)?'border-muji-primary bg-stone-100':'')}><input type="checkbox" className="h-4 w-4 accent-muji-primary" checked={types.includes(t.id)} disabled={busy} onChange={()=>toggle(t.id)}/>{say(t.label,t.en)}</label>)}</div>
        <div className="mt-2 flex gap-3 text-sm"><button type="button" className="min-h-11 underline" disabled={busy} onClick={()=>setTypes(GIFT_TYPES.map(t=>t.id))}>{say('全部選取','Select all')}</button><button type="button" className="min-h-11 underline" disabled={busy} onClick={()=>setTypes([])}>{say('全部取消','Clear')}</button></div></fieldset>
      <label className="flex min-h-11 items-center justify-between gap-4"><span><span className="text-sm font-medium">{say('也寄 Email 通知','Email me too')}</span><span className="block text-xs text-gray-500">{saved.emailAvailable?say('最多每 3 小時一封，列出這段時間的新贈物。','At most one email every 3 hours, listing the new giveaways.'):say('帳號信箱驗證後才能寄送。','Available after your account email is verified.')}</span></span><input type="checkbox" className="h-5 w-5 accent-muji-primary" checked={email&&saved.emailAvailable} disabled={busy||!saved.emailAvailable||!types.length} onChange={e=>setEmail(e.target.checked)}/></label>
      {saved.pushDevices===0&&<p className="rounded-xl bg-amber-50 p-3 text-sm leading-6">{say('目前沒有已開啟通知的 Wishlist App。在手機 App 登入同一個帳號並允許通知後，才收得到推播。','No Wishlist app with notifications is signed in to this account yet. Sign in to the app on your phone and allow notifications to receive them.')}</p>}
      <div className="flex flex-wrap items-center gap-3"><button className={button+' gift-watch-save bg-muji-primary text-white'} disabled={busy||!changed} onClick={()=>void save()}><Bell size={16} className="mr-1 inline" aria-hidden="true"/>{busy?say('儲存中…','Saving…'):types.length?say('儲存贈物通知','Save giveaway notices'):say('停止贈物通知','Stop giveaway notices')}</button>
        {saved.types.length>0&&!changed&&<span className="inline-flex items-center text-sm text-green-700"><Check size={16} className="mr-1" aria-hidden="true"/>{say(`已關注 ${saved.types.length} 類`,`Following ${saved.types.length} ${saved.types.length===1?'kind':'kinds'}`)}</span>}</div>
      {notice&&<p role="status" aria-live="polite" className="text-sm">{notice}</p>}
    </>}
  </section>;
}
