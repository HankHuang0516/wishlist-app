import { privateContactField } from './listingPolicy';
// Public comments carry the item name and, when it is safe to publish, the buyer's own question as they wrote it.
// They never carry the buyer's name, account or contact details.
export const WISHLIST_PAGE_ID = '61595150241978';
export const WISHLIST_PAGE_NAME = 'Wishlist.AI';
export const RELAY_PAGE_ID = '100053445261716';
export const RELAY_PAGE_NAME = '兩隻小豬';
// Hank 2026-11-30: ask as Wishlist.AI first; only when Wishlist.AI cannot comment on a post, ask as 兩隻小豬.
const PAGES = [
 { actingPageId: WISHLIST_PAGE_ID, actingPageName: WISHLIST_PAGE_NAME, profileUrl: 'https://www.facebook.com/profile.php?id=' + WISHLIST_PAGE_ID },
 { actingPageId: RELAY_PAGE_ID, actingPageName: RELAY_PAGE_NAME, profileUrl: 'https://www.facebook.com/twopiggyhavefun/' },
];
const common = { channel: 'FACEBOOK_UI', routeKind: 'PUBLIC_COMMENT', requiresNormalUiAndReadback: true } as const;
export const pageIdentity = (actingPageId: unknown) => { const page = PAGES.find(p => p.actingPageId === actingPageId); return page ? { ...page, ...common } : null; };
// The top-level fields stay those of 兩隻小豬 so a relay tool from before 2026-11-30 still reads the identity it checks.
export const relayIdentity = () => ({ ...pageIdentity(RELAY_PAGE_ID)!, identities: PAGES.map(p => pageIdentity(p.actingPageId)!), preferredPageId: WISHLIST_PAGE_ID, fallbackPageId: RELAY_PAGE_ID });
export function publicCommentRoute(route: any, sourceUrl: string): boolean {
 if (route?.routeKind !== 'PUBLIC_COMMENT' || route.channel !== 'FACEBOOK_UI' || !pageIdentity(route.actingPageId) || route.publicRouteUrl !== sourceUrl) return false;
 try { const u=new URL(sourceUrl); return u.protocol==='https:' && !u.username && !u.password && !u.port && u.hostname==='www.facebook.com' && !u.search && !u.hash && /^\/groups\/\d+\/posts\/\d+\/?$/.test(u.pathname); } catch { return false; }
}
export const activePublicCommentRoute = (route: any, sourceUrl: string) => publicCommentRoute(route, sourceUrl);
const MAX_BUYER_TEXT = 300;
// Stricter than the listing check, because this text is published under our page: phone numbers written with dashes,
// spaces or dots (mobile and landline), LINE handles and any link.
const PUBLIC_CONTACT = [/(?:^|\D)0\d(?:[-\s.]?\d){7,9}(?:\D|$)/, /\+886/, /https?:\/\/|www\.|line\.me|lin\.ee/i, /\bLINE\b\s*(?:ID)?\s*[:：@]|加賴|賴\s*[:：]|@[A-Za-z0-9._-]{3,}/i];
const oneLine = (value: string) => value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
// The buyer's words go out unchanged, on one line (a line break would send the comment early) and with their corner
// brackets swapped so the quote around them stays readable. Text that holds a phone number, an e-mail address, a LINE ID
// or a link is never published: the comment then asks without it.
export function publishableQuestions(questions: unknown): string[] | null {
 if (!Array.isArray(questions) || !questions.length) return null;
 const lines = questions.map(q => typeof q === 'string' ? oneLine(q).replace(/「/g, '『').replace(/」/g, '』') : '');
 if (lines.some(q => !q || privateContactField({ title: q }) || PUBLIC_CONTACT.some(re => re.test(q))) || lines.join('').length > MAX_BUYER_TEXT) return null;
 return lines;
}
const itemName = (title: unknown, max: number) => typeof title === 'string' ? title.replace(/^來源線索：/, '').replace(/[\u0000-\u001f\u007f「」]/g, '').trim().slice(0, max) : '';
// A gift (giftRound.ts) is asked in Wishlist's own words for everyone who wants it, never in anyone's question, and says
// how many people want it and how many of them by auto-ask, as it is (Hank 2026-11-30:「代問就實話說有幾個人自動代問
// 得標後抽籤」「顯示統一由wishlist 負責代問即可 不然多個代問會出現衝突」).
export type CommentQueue = { askers: number; auto: number };
export function queueSentence(queue: CommentQueue) {
 const n = Math.max(1, queue.askers), m = Math.min(queue.auto, n);
 const who = m === n ? (n === 1 ? '有 1 位' : '目前有 ' + n + ' 位') + ' Wishlist 使用者透過自動代問想索取' : m ? '目前有 ' + n + ' 位 Wishlist 使用者想索取（其中 ' + m + ' 位是自動代問）' : (n === 1 ? '有 1 位' : '目前有 ' + n + ' 位') + ' Wishlist 使用者想索取';
 return who + (n > 1 ? '，若您願意贈送，我們會抽籤選出一位。' : '，若您願意贈送，請回覆告訴我們。');
}
const giftComment = (name: string, queue: CommentQueue) => '您好，請問' + (name ? '「' + name + '」' : '這件贈物') + '還在嗎？' + queueSentence(queue) + '謝謝。';
const commentWith = (name: string, asked: string[] | null, queue?: CommentQueue | null) => { if (queue) return giftComment(name, queue); const item = name ? '「' + name + '」' : '這件商品';
 return asked ? '您好，請問' + item + '還在嗎？有買家想問：' + asked.map(q => '「' + q + '」').join('') + '謝謝。' : '您好，請問' + item + '目前仍在售嗎？售價及取貨方式為何？謝謝。'; };
export function publicCommentText(title: unknown, questions?: unknown, queue?: CommentQueue | null) { return commentWith(itemName(title, 80), publishableQuestions(questions), queue); }
// Some platforms cap what one question may hold (露天問與答: 250 characters). The buyer's words matter more than the full
// item name, so a long name is shortened first (to no fewer than 12 characters); only when the question still does not
// fit does the comment ask without it.
export function boundedCommentText(title: unknown, questions: unknown, maxChars: number, queue?: CommentQueue | null) {
 const full = itemName(title, 80);
 const fit = (asked: string[] | null, minName: number) => {
  const text = commentWith(full, asked, queue); if (text.length <= maxChars) return text;
  // 「name」 replaces 這件商品 (4 characters): the name may hold maxChars - (length without it) + 2 characters, one of them …
  const room = maxChars - commentWith('', asked, queue).length + 2 - 1;
  return room >= minName ? commentWith(full.slice(0, room) + '…', asked, queue) : null;
 };
 const asked = queue ? null : publishableQuestions(questions), withBuyer = asked && fit(asked, 12);
 return withBuyer ? { text: withBuyer, buyerTextIncluded: true } : { text: fit(null, 1) ?? commentWith('', null, queue), buyerTextIncluded: false };
}
export function publicCommentPayload(route: any, sourceUrl: string, title?: unknown, questions?: unknown, queue?: CommentQueue | null) {
 if (!activePublicCommentRoute(route,sourceUrl)) throw new Error('BOUND_ACTIVE_PUBLIC_COMMENT_ROUTE_REQUIRED');
 return {...pageIdentity(route.actingPageId)!,postUrl:sourceUrl,text:publicCommentText(title,questions,queue),buyerTextIncluded:!queue&&!!publishableQuestions(questions)};
}
