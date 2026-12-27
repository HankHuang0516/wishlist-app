import {Router} from 'express';

type Db={$queryRaw:(query:TemplateStringsArray)=>PromiseLike<unknown>};

// Says whether this process can serve: it answers and reaches the database. A deploy waits for it before switching over.
// Anyone can call it, so however many ask at once there is one database query, and an answer is reused for a second.
export function createHealthRoutes(db:Db,{timeoutMs=2000,reuseMs=1000}:{timeoutMs?:number;reuseMs?:number}={}){
 const router=Router();
 let current:Promise<boolean>|null=null,until=0,stuck=false;
 const check=()=>{
  if(current&&Date.now()<until)return current;
  if(stuck)return Promise.resolve(false); // the last query never came back; do not queue another behind it
  until=Infinity;stuck=true;
  let timer:NodeJS.Timeout;
  const asked=Promise.resolve(db.$queryRaw`SELECT 1`).then(()=>true,()=>false).finally(()=>{stuck=false;});
  const late=new Promise<boolean>(resolve=>{timer=setTimeout(()=>resolve(false),timeoutMs);});
  current=Promise.race([asked,late]).finally(()=>{clearTimeout(timer);until=Date.now()+reuseMs;});
  return current;
 };
 router.get('/',async(_req,res)=>{const ok=await check();res.set('Cache-Control','no-store').status(ok?200:503).json({ok});});
 return router;
}
