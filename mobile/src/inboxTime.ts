// Inbox times, Taiwan time (UTC+8, no daylight saving): today 14:05, yesterday 昨天 14:05, this year 12/1 14:05, older 2025/12/1.
// A list item without a known time shows none (Hank 2026-12-03: the 代問 list had no time at all).
const TAIPEI=8*3600000,DAY=86400000;
export function inboxTime(iso:string|null|undefined,now=new Date()):string{
 const t=typeof iso==='string'?Date.parse(iso):NaN;if(!Number.isFinite(t))return '';
 const local=new Date(t+TAIPEI),today=new Date(now.getTime()+TAIPEI);
 const dayOf=(d:Date)=>Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate());
 const hm=`${String(local.getUTCHours()).padStart(2,'0')}:${String(local.getUTCMinutes()).padStart(2,'0')}`,days=Math.round((dayOf(today)-dayOf(local))/DAY);
 if(days<=0)return hm;if(days===1)return '昨天 '+hm;
 const md=`${local.getUTCMonth()+1}/${local.getUTCDate()}`;
 return local.getUTCFullYear()===today.getUTCFullYear()?md+' '+hm:`${local.getUTCFullYear()}/${md}`;
}
