// Reading again by itself while the connection is down. The website and the App share this one copy.
// Reads only: a change (sending, listing, paying, uploading, liking) must never go through here, it could happen twice.

type Read<T>=(signal:AbortSignal)=>Promise<T>;
/** One request of a read, made again by itself when it cannot connect. */
export type Get=<T>(read:Read<T>)=>Promise<T>;
/** When to try at once (the connection is back, the page is in front again), and whether anyone can see the screen now. */
export type Wake={listen:(again:()=>void)=>()=>void;showing:()=>boolean};

export const RETRY_WAITS:readonly number[]=[1_000,3_000,8_000];
export const ATTEMPT_MS=10_000;
export const KEEP_TRYING_MS=30_000;

/** Every try failed to connect. It says nothing about the product itself. */
export class CannotConnect extends Error{constructor(){super('Cannot connect');this.name='CannotConnect';}}
class TookTooLong extends Error{constructor(){super('Took too long');this.name='TimeoutError';}}

const status=(e:unknown)=>typeof (e as {status?:unknown}|null)?.status==='number'?(e as {status:number}).status:0;
/** Only these two answers mean a product was taken down. */
export const isGone=(e:unknown)=>[404,410].includes(status(e));
/** The servers answered with their own trouble: it may pass by itself. */
const stumbled=(e:unknown)=>status(e)>=500;
/** No answer at all, or the servers in front of ours could not reach it. A browser throws a TypeError then; the App's fetch
 *  (Expo) throws a plain Error that only its message tells apart. */
export function cannotConnect(e:unknown):boolean{
 if(status(e))return [502,503,504].includes(status(e));
 return e instanceof TypeError||e instanceof Error&&e.message.startsWith('fetch failed')||e instanceof CannotConnect||['TimeoutError','AbortError','NetworkError'].includes((e as {name?:string}|null)?.name??'');
}

/** One try. It ends when it is answered, takes too long or is no longer wanted, whatever the request underneath does. */
function once<T>(read:Read<T>,signal:AbortSignal,attemptMs:number):Promise<T>{
 return new Promise<T>((resolve,reject)=>{
  const request=new AbortController();
  const end=(finish:()=>void)=>{clearTimeout(timer);signal.removeEventListener('abort',cancel);finish();};
  const cancel=()=>end(()=>{reject(new CannotConnect());request.abort();});
  const timer=setTimeout(()=>end(()=>{reject(new TookTooLong());request.abort();}),attemptMs);
  if(signal.aborted){cancel();return;}
  signal.addEventListener('abort',cancel);
  read(request.signal).then(value=>end(()=>resolve(value)),error=>end(()=>reject(error)));
 });
}

/** `hurry` holds what ends the waits going on now. */
function wait(ms:number,signal:AbortSignal,hurry?:Set<()=>void>):Promise<void>{
 return new Promise(resolve=>{
  const end=()=>{clearTimeout(timer);signal.removeEventListener('abort',end);hurry?.delete(end);resolve();};
  const timer=setTimeout(end,ms);
  if(signal.aborted)end();else{signal.addEventListener('abort',end);hurry?.add(end);}
 });
}

/** One read. When it cannot connect it is tried again after 1, 3 and 8 seconds; any answer from the server is final. */
export async function readAgain<T>(read:Read<T>,signal:AbortSignal,{waits=RETRY_WAITS,attemptMs=ATTEMPT_MS,trouble,hurry}:{waits?:readonly number[];attemptMs?:number;trouble?:()=>void;hurry?:Set<()=>void>}={}):Promise<T>{
 for(let tries=0;;tries++){
  try{return await once(read,signal,attemptMs);}
  catch(e){
   if(signal.aborted||!cannotConnect(e))throw e;
   if(tries>=waits.length)throw new CannotConnect();
   trouble?.();await wait(waits[tries],signal,hurry);
   if(signal.aborted)throw new CannotConnect();
  }
 }
}

/** Reads for one screen and stays with it: after the tries above it goes on every 30 seconds, and at once on `wake`, until it
 *  is answered or the returned function is called (other conditions, screen left). Nothing is reported after that call, so a
 *  late answer cannot replace what is shown now. The servers' own trouble (500) is reported at once and tried three more times
 *  behind it: `trying` says another try is coming, so it must stay possible to stop. */
export function keepReading<T>(run:(get:Get)=>Promise<T>,on:{done:(value:T)=>void;failed:(error:unknown,trying:boolean)=>void;trouble:()=>void;down:()=>void},wake:Wake,attemptMs=ATTEMPT_MS):()=>void{
 const wanted=new AbortController();
 const hurry=new Set<()=>void>();
 let timer:ReturnType<typeof setTimeout>|undefined,unlisten:(()=>void)|undefined,reading=false,stumbles=0;
 const stop=()=>{clearTimeout(timer);unlisten?.();wanted.abort();};
 const again=()=>{if(reading)for(const end of [...hurry])end();else void attempt([]);};
 const lost=()=>{unlisten??=wake.listen(again);};
 const later=(ms=KEEP_TRYING_MS)=>{timer=setTimeout(()=>{if(wake.showing())void attempt([]);else later();},ms);};
 const failed=(error:unknown)=>{const ms=stumbled(error)?RETRY_WAITS[stumbles++]:undefined;if(ms===undefined)stop();else later(ms);on.failed(error,ms!==undefined);};
 async function attempt(waits:readonly number[]){
  if(reading||wanted.signal.aborted)return;
  reading=true;clearTimeout(timer);
  let finish:()=>void;
  try{
   const value=await run(read=>readAgain(read,wanted.signal,{waits,attemptMs,hurry,trouble:()=>{if(!wanted.signal.aborted){lost();on.trouble();}}}));
   finish=()=>{stop();on.done(value);};
  }catch(error){finish=error instanceof CannotConnect?()=>{later();on.down();}:()=>failed(error);}
  reading=false;
  if(!wanted.signal.aborted)finish();
 }
 void attempt(RETRY_WAITS);
 return stop;
}

/** What the screens say, Chinese and English. */
export const READ_COPY={
 reconnecting:['連線不穩，正在重新連線','Connection is unstable. Reconnecting…'],
 kept:['現在連不上，商品還在。連線恢復後會自動更新','Can’t connect. Items are still here and will update when you’re back online'],
 /** The same on the website's one small line. */
 keptLine:['現在連不上，商品還在。連線恢復後會自動更新','Can’t connect. Will update when you’re back online'],
 fresh:['現在連不上，連線恢復後會自動載入','Can’t connect. This will load when you’re back online'],
 gone:['這件商品已下架或不再公開','This item has been taken down or is no longer public'],
 shopGone:['這個賣場已停止公開或連結無效','This storefront is no longer public, or the link is invalid'],
 unreadable:['這件商品現在讀不到','This item can’t be read right now'],
} as const;
