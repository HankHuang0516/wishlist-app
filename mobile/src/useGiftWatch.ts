import {useEffect,useRef,useState} from 'react';
import {ApiError,createApi} from './api';
import {giftAskIssue,giftSaveFailure,giftWatchBody,giftWatchDelay,giftWatchInput,readGiftWatch,saveGiftWatch,type GiftWatch,type GiftWatchInput} from './giftWatch';
// 贈物通知 settings: a failed read is read again by itself (growing wait, at most ~30 s); a failed save of the idempotent
// PUT is sent again by itself, except a rejected input (400: the server's words) or an ended session (401).
export type GiftWatchReading='reading'|'rereading'|'signed-out'|'unsupported'|'done';
const same=(a:GiftWatchInput,b:GiftWatchInput)=>JSON.stringify(giftWatchBody(a))===JSON.stringify(giftWatchBody(b));
export function useGiftWatch(api:ReturnType<typeof createApi>,userId:number){
 const [watch,setWatch]=useState<GiftWatch|null>(null),[draft,setDraft]=useState<GiftWatchInput|null>(null),[reading,setReading]=useState<GiftWatchReading>('reading');
 const [saving,setSaving]=useState<'idle'|'sending'|'resending'>('idle'),[issue,setIssue]=useState(''),[saved,setSaved]=useState<GiftWatch|null>(null);
 const epoch=useRef(0),readTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),saveTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),inFlight=useRef(false),controller=useRef<AbortController|null>(null);
 useEffect(()=>{const g=++epoch.current,abort=new AbortController();controller.current=abort;let attempt=0;inFlight.current=false;
  setWatch(null);setDraft(null);setSaved(null);setIssue('');setSaving('idle');setReading('reading');
  const read=async()=>{try{const next=await readGiftWatch(api,abort.signal);if(epoch.current!==g)return;setWatch(next);setDraft(giftWatchInput(next));setReading('done');}
   catch(error){if(epoch.current!==g)return;
    // 404: a server without 贈物通知 yet, so the card is not shown. 401/403: the session ended; App signs out.
    if(error instanceof ApiError&&error.status===404){setReading('unsupported');return;}if(error instanceof ApiError&&(error.status===401||error.status===403)){setReading('signed-out');return;}
    setReading('rereading');readTimer.current=setTimeout(()=>void read(),giftWatchDelay(attempt++,error instanceof ApiError?error.retryAfterSeconds:undefined));}};
  void read();return()=>{epoch.current++;abort.abort();clearTimeout(readTimer.current);clearTimeout(saveTimer.current);};},[api,userId]);
 async function send(input:GiftWatchInput,attempt:number){const g=epoch.current;inFlight.current=true;setSaving(attempt?'resending':'sending');
  try{const next=await saveGiftWatch(api,input,controller.current?.signal);if(epoch.current!==g)return;setWatch(next);setSaved(next);setSaving('idle');
   // Words changed while this was on its way stay as typed; otherwise show what the server keeps.
   setDraft(current=>!current||same(current,input)?giftWatchInput(next):current);}
  catch(error){if(epoch.current!==g)return;const failure=giftSaveFailure(error);if(failure.kind==='stop'){setIssue(failure.message);setSaving('idle');return;}
   setSaving('resending');saveTimer.current=setTimeout(()=>void send(input,attempt+1),giftWatchDelay(attempt,error instanceof ApiError?error.retryAfterSeconds:undefined));}
  finally{if(epoch.current===g)inFlight.current=false;}}
 /** Sends the whole draft now (also cutting short a wait before sending again); false when nothing was sent. */
 function save(){if(!draft||inFlight.current)return false;const problem=giftAskIssue(draft.askText);if(problem){setIssue(problem);return false;}
  clearTimeout(saveTimer.current);setIssue('');setSaved(null);void send(draft,0);return true;}
 function update(changes:Partial<GiftWatchInput>){setDraft(current=>current&&{...current,...changes});setSaved(null);setIssue('');}
 return {watch,draft,reading,saving,issue,saved,update,save};
}
