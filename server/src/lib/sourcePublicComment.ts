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
const commentWith = (name: string, asked: string[] | null) => { const item = name ? '「' + name + '」' : '這件商品';
 return asked ? '您好，請問' + item + '還在嗎？有買家想問：' + asked.map(q => '「' + q + '」').join('') + '謝謝。' : '您好，請問' + item + '目前仍在售嗎？售價及取貨方式為何？謝謝。'; };
export function publicCommentText(title: unknown, questions?: unknown) { return commentWith(itemName(title, 80), publishableQuestions(questions)); }
// Some platforms cap what one question may hold (露天問與答: 250 characters). The buyer's words matter more than the full
// item name, so a long name is shortened first (to no fewer than 12 characters); only when the question still does not
// fit does the comment ask without it.
export function boundedCommentText(title: unknown, questions: unknown, maxChars: number) {
 const full = itemName(title, 80);
 const fit = (asked: string[] | null, minName: number) => {
  const text = commentWith(full, asked); if (text.length <= maxChars) return text;
  // 「name」 replaces 這件商品 (4 characters): the name may hold maxChars - (length without it) + 2 characters, one of them …
  const room = maxChars - commentWith('', asked).length + 2 - 1;
  return room >= minName ? commentWith(full.slice(0, room) + '…', asked) : null;
 };
 const asked = publishableQuestions(questions), withBuyer = asked && fit(asked, 12);
 return withBuyer ? { text: withBuyer, buyerTextIncluded: true } : { text: fit(null, 1) ?? commentWith('', null), buyerTextIncluded: false };
}
export function publicCommentPayload(route: any, sourceUrl: string, title?: unknown, questions?: unknown) {
 if (!activePublicCommentRoute(route,sourceUrl)) throw new Error('BOUND_ACTIVE_PUBLIC_COMMENT_ROUTE_REQUIRED');
 return {...pageIdentity(route.actingPageId)!,postUrl:sourceUrl,text:publicCommentText(title,questions),buyerTextIncluded:!!publishableQuestions(questions)};
}
