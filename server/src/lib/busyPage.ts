import type { Request, Response } from 'express';

/** Somebody opening an address in a browser: what they get back is the whole page they see. Scripts, pictures and
 *  the app's own reads say in Sec-Fetch-Dest that they are not that; a browser too old to say so asks for HTML by name.
 *  An /api/ address always answers as the API does. */
export function opensPage(req: Request): boolean {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || /^\/(?:api\/|mcp(?:\/|$))/i.test(req.path)) return false;
    const destination = req.headers['sec-fetch-dest'];
    return destination === undefined ? /\btext\/html\b/i.test(req.headers.accept ?? '') : destination === 'document';
}

// The same rule as the site itself: Chinese for a Chinese browser, English for any other (client getDisplayLocale).
const inChinese = (req: Request) => { const first = req.acceptsLanguages()[0]; return first === undefined || first === '*' || /^zh\b/i.test(first); };

const words = {
    chinese: { lang: 'zh-Hant', title: '現在很多人在看', tab: '現在很多人在看｜Wishlist.ai', seconds: '# 秒後會自動重新整理', minutes: '大約 # 分鐘後會自動重新整理', now: '正在重新整理…', nothing: '不用按任何東西' },
    english: { lang: 'en', title: 'A lot of people are here right now', tab: 'A lot of people are here right now | Wishlist.ai', seconds: 'This page reloads by itself in # seconds.', minutes: 'This page reloads by itself in about # minutes.', now: 'Reloading…', nothing: 'You do not need to do anything.' },
};

/** Tells somebody whose page was held back by a rate limit when it will open, and opens it then.
 *
 *  The browser reloads once, never before the limit allows it: `retryAfter` (seconds) is what the limiter answered, and
 *  a few seconds more, different for each visitor, keep everybody behind one address from coming back in the same instant.
 *  The reload is the browser's own (meta refresh), so it needs no script; the script only counts down. */
export function sendBusyPage(req: Request, res: Response, retryAfter: number) {
    const wait = Math.max(1, Math.ceil(retryAfter)) + 1 + Math.floor(Math.random() * 5);
    const text = inChinese(req) ? words.chinese : words.english;
    const left = (seconds: number) => seconds <= 90 ? text.seconds.replace('#', String(seconds)) : text.minutes.replace('#', String(Math.round(seconds / 60)));
    res.status(429).set({ 'Retry-After': String(wait), 'Cache-Control': 'no-store' }).vary('Accept').vary('Accept-Language').type('html').send(`<!doctype html>
<html lang="${text.lang}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="${wait}">
<title>${text.tab}</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f7f5f2;color:#3f3a36;font-family:system-ui,-apple-system,"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif;text-align:center}main{padding:24px;max-width:26rem}strong{display:block;font-size:.95rem;color:#78716c}h1{font-size:1.5rem;line-height:1.4;margin:12px 0}p{font-size:1.05rem;line-height:1.7;margin:0;text-wrap:balance}</style></head>
<body><main><strong>Wishlist.ai</strong><h1>${text.title}</h1><p id="left">${left(wait)}</p><p>${text.nothing}</p></main>
<script>(function(){var p=document.getElementById('left'),end=Date.now()+${wait}*1000,t=${JSON.stringify([text.seconds, text.minutes, text.now])};setInterval(function(){var s=Math.ceil((end-Date.now())/1000);p.textContent=s<=0?t[2]:s<=90?t[0].replace('#',s):t[1].replace('#',Math.round(s/60));},1000);})();</script></body></html>`);
}
