import {useState} from 'react';
import {Bell,Check} from 'lucide-react';
import MarketplaceDialog from './MarketplaceDialog';
import {GIFT_ASK_MAX,GIFT_TYPES,giftAllowanceNote,giftKindsLabel,useGiftWatch,type GiftWatchDraft} from '../lib/giftWatch';
import {getDisplayLocale} from '../utils/localization';
import './giftWatch.css';
const say=(zh:string,en:string)=>getDisplayLocale().startsWith('zh')?zh:en;
const toggle=(on:boolean,label:string,disabled:boolean,change:(v:boolean)=>void)=><button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={()=>change(!on)} className={'gift-toggle'+(on?' on':'')}><span/></button>;

// 贈物通知 and 新贈物自動代問 in a dialog: one scrolling body and a fixed footer with the one save button (Hank's design
// rules for web dialogs). Opened from 贈物專區 and from 設定 › 通知.
export function GiftWatchDialog({token,preset,onClose}:{token:string;preset?:string;onClose:()=>void}){
  const w=useGiftWatch(token,preset),d=w.draft;
  const footer=d&&w.saved?<div className="gift-watch-footer">{w.saved.types.length>0&&!w.changed&&!w.saving?<span className="gift-ok"><Check size={15} aria-hidden="true"/>{say(`已關注 ${w.saved.types.length} 類`,`Following ${w.saved.types.length}`)}</span>:<span/>}
    <button className="gift-save" disabled={!!w.saving||!w.changed||(d.autoAsk&&!d.askText.trim())} onClick={()=>w.save({...d,email:d.email&&w.saved!.emailAvailable&&d.types.length>0,autoAsk:d.autoAsk&&d.types.length>0})}><Bell size={16} aria-hidden="true"/>{w.saving==='again'?say('正在重新傳送…','Sending again…'):w.saving?say('儲存中…','Saving…'):d.types.length?say('儲存贈物通知','Save giveaway notices'):say('停止贈物通知','Stop giveaway notices')}</button></div>:undefined;
  return <MarketplaceDialog title={say('贈物通知','Giveaway notices')} closeLabel={say('關閉','Close')} onClose={onClose} footer={footer}><GiftWatchFields w={w}/></MarketplaceDialog>;
}
function GiftWatchFields({w}:{w:ReturnType<typeof useGiftWatch>}){
  const d=w.draft,s=w.saved,busy=!!w.saving,set=(patch:Partial<GiftWatchDraft>)=>w.setDraft(old=>old&&({...old,...patch}));
  if(!d||!s)return <div className="gift-watch">{w.refused?<p role="alert">{w.refused}</p>:<p role="status">{w.reading==='again'?say('正在重新讀取…','Reading again…'):say('正在讀取贈物通知設定…','Reading giveaway notice settings…')}</p>}</div>;
  const kind=(id:string)=>set({types:d.types.includes(id)?d.types.filter(x=>x!==id):GIFT_TYPES.map(g=>g.id).filter(g=>g===id||d.types.includes(g))});
  return <div className="gift-watch">
    <p className="gift-lead">{say('選擇想關注的贈物類型，贈物專區有新的就通知你：推播到已登入的 Wishlist App，也可以寄到已驗證的信箱。','Choose the kinds of giveaways to follow. New ones are pushed to your signed-in Wishlist app, and can be emailed to a verified address.')}</p>
    <fieldset><legend>{say('關注的類型','Kinds to follow')}</legend><div className="gift-pills">{GIFT_TYPES.map(t=><button type="button" key={t.id} aria-pressed={d.types.includes(t.id)} disabled={busy} className={d.types.includes(t.id)?'on':''} onClick={()=>kind(t.id)}>{d.types.includes(t.id)&&<Check size={14} aria-hidden="true"/>}{say(t.label,t.en)}</button>)}</div></fieldset>
    <div className="gift-row"><div><b>{say('也寄 Email','Email me too')}</b><span>{s.emailAvailable?say('最多每 3 小時一封，列出這段時間的新贈物','At most one email every 3 hours, listing the new giveaways'):say('帳號信箱驗證後才能寄送','Available after your account email is verified')}</span></div>{toggle(d.email&&s.emailAvailable,say('也寄 Email','Email me too'),busy||!s.emailAvailable||!d.types.length,v=>set({email:v}))}</div>
    <div className="gift-row"><div><b>{say('新贈物自動代問','Auto-ask for new giveaways')}</b><span>{say('有新的贈物時，Wishlist AI 立刻用下面這句幫你問贈送者；多人想要時，贈送者答應後抽籤選一位','When a new giveaway arrives, Wishlist AI asks the giver right away in these words; when several people want it, one is drawn once the giver agrees')}</span></div>{toggle(d.autoAsk,say('新贈物自動代問','Auto-ask for new giveaways'),busy||!d.types.length,v=>set({autoAsk:v}))}</div>
    {d.autoAsk&&<>
      <label className="gift-text"><span>{say('代問內容（會原文轉給贈送者，不要寫電話或 LINE）','What to ask (sent to the giver as written; no phone number or LINE)')}</span><textarea rows={2} maxLength={GIFT_ASK_MAX} value={d.askText} disabled={busy} onChange={e=>set({askText:e.target.value})}/><small>{[...d.askText].length}/{GIFT_ASK_MAX}</small></label>
      <div className="gift-per-day"><span>{say('每天最多自動代問','Auto-ask at most')}</span><div role="radiogroup" aria-label={say('每天最多自動代問','Auto-ask at most')}>{([1,2,3] as const).map(n=><button type="button" role="radio" key={n} aria-checked={d.askPerDay===n} className={d.askPerDay===n?'on':''} disabled={busy} onClick={()=>set({askPerDay:n})}>{say(`${n} 件`,`${n} a day`)}</button>)}</div></div>
      <p className="gift-quota">{giftAllowanceNote(s.allowance)}</p>
    </>}
    {s.pushDevices===0&&d.types.length>0&&!(d.email&&s.emailAvailable)&&<p className="gift-note">{s.emailAvailable?say('這個帳號還沒有開啟通知的 Wishlist App；勾選 Email 也能收到。','No Wishlist app with notifications is signed in yet; tick email to be told by email.'):say('在手機 App 登入同一個帳號並允許通知，才收得到推播。','Sign in to the Wishlist app on your phone and allow notifications to receive them.')}</p>}
    {w.refused&&<p role="alert" className="gift-refused">{w.refused}</p>}
    {w.notice&&<p role="status" aria-live="polite">{w.notice}</p>}
  </div>;
}

/** 設定 › 通知: what is followed now, and the same dialog to change it. */
export function GiftWatchSummary({token}:{token:string}){
  const [open,setOpen]=useState(false),[version,setVersion]=useState(0);
  return <div className="gift-summary"><SummaryRows key={version} token={token}/>
    <button type="button" className="gift-change" onClick={()=>setOpen(true)}>{say('變更贈物通知 ›','Change giveaway notices ›')}</button>
    {open&&<GiftWatchDialog token={token} onClose={()=>{setOpen(false);setVersion(v=>v+1);}}/>}
  </div>;
}
function SummaryRows({token}:{token:string}){
  const w=useGiftWatch(token),s=w.saved;
  return <>
    {!s?<p role="status">{w.refused||(w.reading==='again'?say('正在重新讀取…','Reading again…'):say('正在讀取贈物通知設定…','Reading giveaway notice settings…'))}</p>:<>
      <div><span>{say('關注的類型','Kinds followed')}</span><em>{s.types.length?giftKindsLabel(s.types):say('沒有','None')}</em></div>
      <div><span>{say('通知方式','How you are told')}</span><em>{[s.pushDevices?say(`App 推播（${s.pushDevices} 支手機）`,`App push (${s.pushDevices})`):say('App 推播（尚未有手機開啟通知）','App push (no phone signed in yet)'),...(s.email&&s.emailAvailable?['Email']:[])].join(' ＋ ')}</em></div>
      <div><span>{say('新贈物自動代問','Auto-ask')}</span><em>{s.autoAsk?say(`開啟 · 每天最多 ${s.askPerDay} 件`,`On · at most ${s.askPerDay} a day`)+(s.allowance.premium?'':say(` · 本週代問額度剩 ${s.allowance.freeRemaining} 次`,` · ${s.allowance.freeRemaining} inquiries left this week`)):say('關閉','Off')}</em></div>
    </>}
  </>;
}
