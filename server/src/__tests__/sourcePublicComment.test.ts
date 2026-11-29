import {activePublicCommentRoute,pageIdentity,publicCommentPayload,publicCommentRoute,publishableQuestions,relayIdentity,RELAY_PAGE_ID,RELAY_PAGE_NAME,WISHLIST_PAGE_ID,WISHLIST_PAGE_NAME} from '../lib/sourcePublicComment';
const url='https://www.facebook.com/groups/123/posts/456';
const route={routeKind:'PUBLIC_COMMENT',channel:'FACEBOOK_UI',actingPageId:RELAY_PAGE_ID,publicRouteUrl:url};
const wishlist={...route,actingPageId:WISHLIST_PAGE_ID};
test('Wishlist.AI and 兩隻小豬 may both comment on the exact original post; nothing else may',()=>{
 expect(activePublicCommentRoute(route,url)).toBe(true);expect(activePublicCommentRoute(wishlist,url)).toBe(true);
 for(const patch of [{actingPageId:'personal'},{publicRouteUrl:url+'7'},{routeKind:'DM'},{channel:'EMAIL'}])expect(activePublicCommentRoute({...route,...patch},url)).toBe(false);
 expect(pageIdentity('personal')).toBeNull();
});
test('identity discovery prefers Wishlist.AI and keeps the fields an older relay tool checks',()=>{
 const id=relayIdentity();
 expect(id).toMatchObject({actingPageId:'100053445261716',actingPageName:'兩隻小豬',profileUrl:'https://www.facebook.com/twopiggyhavefun/',channel:'FACEBOOK_UI',routeKind:'PUBLIC_COMMENT',requiresNormalUiAndReadback:true,preferredPageId:WISHLIST_PAGE_ID,fallbackPageId:RELAY_PAGE_ID});
 expect(id.identities.map(i=>[i.actingPageId,i.actingPageName])).toEqual([[WISHLIST_PAGE_ID,WISHLIST_PAGE_NAME],[RELAY_PAGE_ID,RELAY_PAGE_NAME]]);
});
test('the comment names the page it is sent as',()=>{
 expect(publicCommentPayload(wishlist,url,'樹屋')).toMatchObject({actingPageId:WISHLIST_PAGE_ID,actingPageName:'Wishlist.AI',postUrl:url});
 expect(publicCommentPayload(route,url,'樹屋')).toMatchObject({actingPageId:RELAY_PAGE_ID,actingPageName:'兩隻小豬',postUrl:url});
 expect(()=>publicCommentPayload({...route,actingPageId:'personal'},url,'樹屋')).toThrow('BOUND_ACTIVE_PUBLIC_COMMENT_ROUTE_REQUIRED');
});
test("the buyer's question goes out as written, after our item name, and never the buyer's account",()=>{
 const p=publicCommentPayload({...wishlist,buyerName:'私人姓名',buyerPhone:'0912345678'},url,'歌林 Kolin 智慧型電子式除濕機 KJ-MNR901',['請問台北可以面交嗎']);
 expect(p.text).toBe('您好，請問「歌林 Kolin 智慧型電子式除濕機 KJ-MNR901」還在嗎？有買家想問：「請問台北可以面交嗎」謝謝。');
 expect(p.buyerTextIncluded).toBe(true);expect(JSON.stringify(p)).not.toMatch(/私人姓名|0912345678/);
 expect(publicCommentPayload(route,url,'來源線索：環太平洋機器人公仔 6隻',['還在嗎','可以寄送嗎？']).text).toBe('您好，請問「環太平洋機器人公仔 6隻」還在嗎？有買家想問：「還在嗎」「可以寄送嗎？」謝謝。');
 expect(publicCommentPayload(route,url,undefined,['  有\n盒子嗎\t']).text).toBe('您好，請問這件商品還在嗎？有買家想問：「有 盒子嗎」謝謝。');
 expect(publicCommentPayload(route,url,'A「B」\u0007',['是「全新」嗎']).text).toBe('您好，請問「AB」還在嗎？有買家想問：「是『全新』嗎」謝謝。');
});
test('a question holding contact details or a link, or too long, is not published: the comment asks without it',()=>{
 const fixed='您好，請問「樹屋」目前仍在售嗎？售價及取貨方式為何？謝謝。';
 for(const q of [['我電話0912345678'],['我電話0912-345-678'],['打 0912 345 678'],['市話02-2345-6789'],['+886 912345678'],['LINE: abc123'],['加賴 abc123'],['@my_handle'],['寫信到 a.b@example.com'],['LINE ID: abc123'],['看這裡 https://example.com/x'],['加我 line.me/ti/p/abc'],['還在嗎','www.example.com'],['字'.repeat(301)],[''],[]]){
  const p=publicCommentPayload(route,url,'樹屋',q);expect(p.text).toBe(fixed);expect(p.buyerTextIncluded).toBe(false);
 }
 expect(publicCommentPayload(route,url,'樹屋').text).toBe(fixed);
 expect(publishableQuestions(['字'.repeat(300)])).toHaveLength(1);
 expect(publishableQuestions(['可以 1000 元嗎','型號 KJ-MNR901 有保固嗎','12/05 下午 3 點可以面交嗎','0930 在淡水可以嗎'])).toHaveLength(4);
});
test('profile, query, userinfo, port, non-HTTPS and other post routes are refused',()=>{
 for(const u of ['https://www.facebook.com/person',url+'?id=1',url+'#id','https://evil.example/groups/123/posts/456','http://www.facebook.com/groups/123/posts/456','https://user@www.facebook.com/groups/123/posts/456','https://www.facebook.com:444/groups/123/posts/456'])expect(publicCommentRoute({...route,publicRouteUrl:u},u)).toBe(false);
});
