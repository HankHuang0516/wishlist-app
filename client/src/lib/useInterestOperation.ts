import {useEffect,useRef,useState} from 'react';
import {pendingRequestKey,privatePendingStore} from './webPendingStore';
import {InterestStore,makeInterestJournal,parseInterestJournal,parseInterestResult,interestPayload,type InterestRead} from './productInterest';
// What could not be read is read again by itself: soon at first, then once a minute, and not while the page is hidden.
export const RETRY_SECONDS=[5,15,30,60],TRIES_BEFORE_ASKING=3;
export function useInterestOperation(read:InterestRead,apiUrl:string,userId:number|null,store:InterestStore){
 const [pending,setPending]=useState<string|null>(null),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[issue,setIssue]=useState(''),[reload,setReload]=useState(0),[tries,setTries]=useState(0);
 const generation=useRef(0),lock=useRef(false),key=useRef(''),rawRef=useRef<string|null>(null);
 function mark(raw:string|null){rawRef.current=raw;setPending(raw);}
 async function accept(value:unknown,raw:string,g:number){const r=await parseInterestResult(value,raw);if(generation.current!==g)return;const scope=key.current;store.invalidate(r.productKey);await privatePendingStore.clear(scope,raw);const left=await privatePendingStore.get(scope);if(generation.current!==g)return;mark(left);setIssue(left?'changed':r.state==='CONFLICT'?'conflict':r.state==='ABANDONED'?'abandoned':'confirmed');if(left&&left!==raw)setReady(false);}
 useEffect(()=>{const g=++generation.current;mark(null);setReady(false);setBusy(false);setIssue('');lock.current=true;if(userId===null){lock.current=false;setReady(true);return;}
 void(async()=>{try{const scope=await pendingRequestKey(apiUrl,userId,'product-like.pending');if(generation.current!==g)return;const raw=await privatePendingStore.get(scope);if(generation.current!==g)return;key.current=scope;mark(raw);if(raw){const r=await parseInterestJournal(raw);try{await accept(await read('/product-interest/operations/'+r.clientActionId+'?productKey='+encodeURIComponent(r.productKey)),raw,g);}catch{if(generation.current===g)setIssue('unknown');}}if(generation.current===g)setReady(true);}catch{if(generation.current===g)setIssue('restore');}finally{if(generation.current===g)lock.current=false;}})();return()=>{generation.current++;};},[read,apiUrl,userId,store,reload]);
 async function toggle(productKey:string){if(userId===null||!ready||lock.current||rawRef.current)return;const current=store.get(productKey)?.own;if(!current)return;lock.current=true;setBusy(true);setIssue('');const g=generation.current,scope=key.current;
 try{const saved=await privatePendingStore.get(scope);if(generation.current!==g)return;if(saved){await parseInterestJournal(saved);if(generation.current===g){mark(saved);setIssue('unknown');}return;}const raw=await makeInterestJournal(productKey,current);if(generation.current!==g)return;await privatePendingStore.save(scope,raw);if(generation.current!==g)return;mark(raw);const request=await parseInterestJournal(raw);if(generation.current!==g)return;await accept(await read('/product-interest/operations/'+request.clientActionId,{method:'POST',body:JSON.stringify(interestPayload(request))}),raw,g);}catch{if(generation.current===g)setIssue(rawRef.current?'unknown':'restore');}finally{if(generation.current===g){lock.current=false;setBusy(false);}}}
 async function recover(mode:'read'|'retry'|'abandon'){if(userId===null||lock.current||!ready||!rawRef.current)return;lock.current=true;setBusy(true);setIssue('');const raw=rawRef.current,g=generation.current;try{const r=await parseInterestJournal(raw),path='/product-interest/operations/'+r.clientActionId;if(generation.current!==g)return;
 await accept(await read(mode==='read'?path+'?productKey='+encodeURIComponent(r.productKey):path+(mode==='abandon'?'/abandon':''),mode==='read'?undefined:{method:'POST',body:JSON.stringify(mode==='abandon'?{productKey:r.productKey,requestHash:r.requestHash}:interestPayload(r))}),raw,g);
 }catch{if(generation.current===g)setIssue('unknown');}finally{if(generation.current===g){lock.current=false;setBusy(false);}}}
 const again=useRef(()=>{});useEffect(()=>{again.current=()=>{if(rawRef.current&&ready)void recover('read');else setReload(v=>v+1);};});
 useEffect(()=>{setTries(0);},[userId,pending]);
 // Only asks what happened. A like whose result is unknown is never sent again without the person asking for it.
 useEffect(()=>{if(userId===null||busy||issue!=='restore'&&!(pending&&issue==='unknown'))return;let timer=0;
  const wait=()=>{timer=window.setTimeout(()=>{if(document.hidden){wait();return;}setTries(n=>n+1);again.current();},RETRY_SECONDS[Math.min(tries,RETRY_SECONDS.length-1)]*1000);};
  wait();return()=>clearTimeout(timer);},[userId,busy,issue,pending,tries]);
 return {pending,ready,busy,issue,unanswered:!!pending&&tries>=TRIES_BEFORE_ASKING,toggle,recover,reload:()=>setReload(v=>v+1)};
}
