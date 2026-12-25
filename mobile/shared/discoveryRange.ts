type Page = { items: {key:string}[]; nextCursor:string|null; snapshot:string; total:number };
type Pause=(ms:number)=>Promise<unknown>;
const sleep:Pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));

/** A product was added, changed or removed since the page the cursor came from: the server's 409, or two pages of different results. */
export const discoveryChanged=(e:unknown)=>e instanceof Error&&(e.message==='Discovery range changed'||(e as {code?:string}).code==='DISCOVERY_RESULTS_CHANGED');

async function readOnce<P extends Page>(read:(cursor:string)=>Promise<P>, count:number, cancelled:()=>boolean):Promise<P>{
 let page=await read('');
 const seen=new Set<string>();
 while(!cancelled()&&page.nextCursor&&page.items.length<Math.min(count,page.total)){
  const cursor=page.nextCursor;
  if(seen.has(cursor))throw Error('Repeated discovery cursor');
  seen.add(cursor);
  const next=await read(cursor);
  if(cancelled())return page;
  if(next.snapshot!==page.snapshot||next.total!==page.total||next.items.length===0||next.items.some(p=>page.items.some(old=>old.key===p.key)))throw Error('Discovery range changed');
  page={...next,items:[...page.items,...next.items]};
 }
 return page;
}

/** Read the first `count` products as one consistent result. When products change part-way it starts over, three times at most. */
export async function readDiscoveryRange<P extends Page>(read:(cursor:string)=>Promise<P>, count:number, cancelled:()=>boolean, pause:Pause=sleep):Promise<P>{
 for(let attempt=1;;attempt++){
  try{return await readOnce(read,count,cancelled);}
  catch(e){if(attempt===3||cancelled()||!discoveryChanged(e))throw e;await pause(attempt*500);if(cancelled())throw e;}
 }
}

/** Go on from a list whose products have changed since: read it again up to what is shown and the batch after it. What is shown
 * stays where it is, with its new facts; what came in meanwhile follows it. A product missing from a complete read is gone. */
export async function continueDiscoveryRange<P extends Page>(read:(cursor:string)=>Promise<P>, shown:P, cancelled:()=>boolean, pause:Pause=sleep):Promise<P>{
 const fresh=await readDiscoveryRange(read,shown.items.length+1,cancelled,pause);
 const now=new Map(fresh.items.map(p=>[p.key,p])),before=new Set(shown.items.map(p=>p.key));
 return {...fresh,items:[...shown.items.flatMap(p=>now.get(p.key)??(fresh.nextCursor?[p]:[])),...fresh.items.filter(p=>!before.has(p.key))]};
}
