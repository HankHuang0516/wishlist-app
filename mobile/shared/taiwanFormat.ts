// Dates and numbers for the App's Chinese text. The App has one language, so none of this may follow the phone's: on Android
// `toLocaleDateString('zh-TW')` answers in the phone's own language ("January 2026") when it does not know zh-TW.

type Style='full'|'full24'|'date'|'yearMonth'|'monthDayWeekday'|'time'|'time24'|'monthDayTime';
const two=(n:number)=>String(n).padStart(2,'0');

/** 2026/1/5 下午1:07:09 and the like, in Taiwan time (no daylight saving), or in the phone's own time zone. */
export function chineseTime(value:string|number|Date,style:Style,zone:'taipei'|'phone'='taipei'):string{
 const date=new Date(value),at=new Date(date.getTime()+(zone==='taipei'?480:-date.getTimezoneOffset())*60_000);
 if(Number.isNaN(at.getTime()))return '';
 const y=at.getUTCFullYear(),m=at.getUTCMonth()+1,d=at.getUTCDate(),h=at.getUTCHours(),min=two(at.getUTCMinutes()),s=two(at.getUTCSeconds());
 const half=h<12?'上午':'下午',h12=h%12||12;
 switch(style){
  case 'full':return `${y}/${m}/${d} ${half}${h12}:${min}:${s}`;
  case 'full24':return `${y}/${m}/${d} ${two(h)}:${min}:${s}`;
  case 'date':return `${y}/${m}/${d}`;
  case 'yearMonth':return `${y}年${m}月`;
  case 'monthDayWeekday':return `${m}月${d}日星期${'日一二三四五六'[at.getUTCDay()]}`;
  case 'time':return `${half}${two(h12)}:${min}`;
  case 'time24':return `${two(h)}:${min}`;
  case 'monthDayTime':return `${m}/${d} ${half}${two(h12)}:${min}`;
 }
}

/** The day in Taiwan, as year, month (1-12) and day. */
export function taiwanDay(value:number|Date):[number,number,number]{
 const at=new Date(new Date(value).getTime()+480*60_000);return [at.getUTCFullYear(),at.getUTCMonth()+1,at.getUTCDate()];
}

/** 12,345.5 whatever the phone's own separators are. */
export function groupedNumber(n:number,digits=3):string{
 const [whole,part='']=Math.abs(n).toFixed(digits).split('.'),rest=part.replace(/0+$/,'');
 const text=whole.replace(/\B(?=(\d{3})+$)/g,',')+(rest?'.'+rest:'');
 return n<0&&/[1-9]/.test(text)?'-'+text:text;
}
