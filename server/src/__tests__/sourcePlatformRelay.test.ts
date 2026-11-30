import {PLATFORM_CHANNELS,buyerChannel,platformMessagePayload,platformOf,platformRelayIdentity,platformRoute,relayLevel} from '../lib/sourcePlatformRelay';
import {boundedCommentText,publicCommentText} from '../lib/sourcePublicComment';
const urls={
 RUTEN:'https://www.ruten.com.tw/item/22646136603920/',
 DCARD:'https://www.dcard.tw/f/fcu_secondhand/p/262421788',
 CAROUSELL:'https://tw.carousell.com/p/%E5%85%A8%E6%96%B0-1474314146/',
 SHOPEE:'https://shopee.tw/Sony-A6400-%E5%96%AE%E6%A9%9F%E8%BA%AB-i.2941581.57359968072',
 THREADS:'https://www.threads.com/@seller.one/post/DgXrXlxmDNB',
};
const routeFor=(key:keyof typeof urls,patch:any={})=>{const p=platformRelayIdentity().find(x=>x.platform===key)!;return {channel:p.channel,routeKind:p.routeKind,publicRouteUrl:urls[key],actingAccountRef:p.accountRefPrefix+'main',...patch};};
test('each platform is recognised from the item page itself; Facebook, LINE and altered links are not platform relays',()=>{
 for(const [key,url] of Object.entries(urls))expect(platformOf(url)).toBe(key);
 for(const u of ['https://www.facebook.com/groups/1/posts/2/','https://openchat.line.me/tw/cover/abc',urls.RUTEN+'?a=1',urls.DCARD+'#c','http://www.ruten.com.tw/item/1/','https://www.ruten.com.tw:444/item/1/','https://user@www.dcard.tw/f/x/p/1','https://www.ruten.com.tw/store/abc/','https://evil.example/item/1/','https://shopee.tw/shop/123'])expect(platformOf(u)).toBeNull();
});
test('a platform route asks on the exact item page, with that platform\'s channel and kind, from our account there',()=>{
 for(const key of Object.keys(urls) as (keyof typeof urls)[])expect(platformRoute(routeFor(key),urls[key])).toBe(true);
 const r=routeFor('RUTEN');
 for(const patch of [{channel:'DCARD_UI'},{routeKind:'PLATFORM_CHAT'},{publicRouteUrl:urls.RUTEN+'x'},{actingAccountRef:'dcard:main'},{actingAccountRef:'ruten:'},{actingAccountRef:'ruten:有空白 的'},{actingAccountRef:undefined},{actingAccountRef:'ruten:'+'a'.repeat(41)}])expect(platformRoute({...r,...patch},urls.RUTEN)).toBe(false);
 expect(platformRoute(r,urls.DCARD)).toBe(false);expect(platformRoute(null,urls.RUTEN)).toBe(false);
 expect(PLATFORM_CHANNELS).toEqual(['RUTEN_UI','DCARD_UI','CAROUSELL_UI','SHOPEE_UI','THREADS_UI']);
});
test('the server writes the text: our item name and the buyer\'s question as written, as on Facebook',()=>{
 const p=platformMessagePayload(routeFor('DCARD'),urls.DCARD,'來源線索：歌林除濕機',['雙北可以面交嗎']);
 expect(p).toMatchObject({platform:'DCARD',channel:'DCARD_UI',routeKind:'PUBLIC_COMMENT',actingAccountRef:'dcard:main',postUrl:urls.DCARD,requiresNormalUiAndReadback:true,buyerTextIncluded:true});
 expect(p.text).toBe(publicCommentText('來源線索：歌林除濕機',['雙北可以面交嗎']));
 expect(platformMessagePayload(routeFor('SHOPEE'),urls.SHOPEE,'相機',['我電話0912345678']).text).toBe('您好，請問「相機」目前仍在售嗎？售價及取貨方式為何？謝謝。');
 expect(()=>platformMessagePayload(routeFor('RUTEN',{actingAccountRef:'shopee:main'}),urls.RUTEN,'書')).toThrow('BOUND_ACTIVE_PLATFORM_ROUTE_REQUIRED');
});
test('露天 holds 250 characters: a long item name is shortened first, and only a question that still does not fit is left out',()=>{
 const name='古今書廊《俱舍論頌講記(上中下)》演培法師│天華出版公司│有劃記'.repeat(3),q=['請問'+'書況'.repeat(90)];
 const p=platformMessagePayload(routeFor('RUTEN'),urls.RUTEN,name,q);
 expect(p.text.length).toBeLessThanOrEqual(250);expect(p.buyerTextIncluded).toBe(true);expect(p.text).toContain('…」還在嗎？有買家想問：「'+q[0]+'」謝謝。');
 const tooLong=platformMessagePayload(routeFor('RUTEN'),urls.RUTEN,name,['問'.repeat(240)]);
 expect(tooLong.buyerTextIncluded).toBe(false);expect(tooLong.text.length).toBeLessThanOrEqual(250);expect(tooLong.text).toMatch(/目前仍在售嗎/);
 const short=platformMessagePayload(routeFor('RUTEN'),urls.RUTEN,'書',['還在嗎']);expect(short.text).toBe('您好，請問「書」還在嗎？有買家想問：「還在嗎」謝謝。');
});
test('boundedCommentText never exceeds the limit, even for a tiny one',()=>{
 for(const max of [20,40,60,120,250])for(const qs of [[],['還在嗎'],['字'.repeat(300)]]){const r=boundedCommentText('很長的商品名稱'.repeat(20),qs,max);if(max>=40)expect(r.text.length).toBeLessThanOrEqual(max);expect(typeof r.buyerTextIncluded).toBe('boolean');}
});
test('installed apps that accept only the channel names they know still open a room delivered on a platform',()=>{
 expect([relayLevel(undefined),relayLevel('2'),relayLevel('3'),relayLevel('4')]).toEqual([0,2,3,0]);
 expect(buyerChannel('RUTEN_UI',0)).toBe('FACEBOOK_UI');expect(buyerChannel('RUTEN_UI',2)).toBe('RUTEN_UI');expect(buyerChannel('RUTEN_UI',3)).toBe('RUTEN_UI');
 // relay=2 clients (Web 2.0.861–2.0.865, App 2.0.24) reject THREADS_UI; they get the Facebook name, relay=3 the real one.
 expect(buyerChannel('THREADS_UI',0)).toBe('FACEBOOK_UI');expect(buyerChannel('THREADS_UI',2)).toBe('FACEBOOK_UI');expect(buyerChannel('THREADS_UI',3)).toBe('THREADS_UI');
 for(const c of ['FACEBOOK_UI','ECLAW','EMAIL'])for(const l of [0,2,3] as const)expect(buyerChannel(c,l)).toBe(c);
});
test('Threads: a public reply under the post itself, from our account there; other Threads pages and hosts are not',()=>{
 expect(platformRoute(routeFor('THREADS'),urls.THREADS)).toBe(true);
 expect(platformMessagePayload(routeFor('THREADS'),urls.THREADS,'來源線索：二手沙發',['可以載到嘉義嗎'])).toMatchObject({platform:'THREADS',channel:'THREADS_UI',routeKind:'PUBLIC_COMMENT',actingAccountRef:'threads:main',maxChars:500,buyerTextIncluded:true});
 for(const u of ['https://www.threads.net/@seller.one/post/DgXrXlxmDNB','https://threads.com/@seller.one/post/DgXrXlxmDNB','https://www.threads.com/@seller.one','https://www.threads.com/search?q=x','https://www.threads.com/@seller.one/post/DgXrXlxmDNB/media'])expect(platformOf(u)).toBeNull();
});
