import { boundedCommentText, type CommentQueue } from './sourcePublicComment';
// Hank 2026-11-30: buyers ask about items from every platform we list, not only Facebook groups. On these platforms the
// question goes out from our own account on that platform, through the platform's normal page:
//  露天   the item's 問與答 (public, answered under the question; 250 characters at most)
//  Dcard  a comment on the original post (public, the author answers as 原 PO)
//  旋轉拍賣, 蝦皮  the platform's chat with the seller (private, the seller answers in the same chat)
//  Threads  a reply under the original post (public, the author answers in the same thread; Hank 2026-11-30:
//           「將 thread 收錄到開發二手商品來源以及聊聊代問」)
// As on Facebook, the server writes the text (our item name and the buyer's question as written, never their account or
// contact details), and a person sends it in the normal UI and reads it back before the delivery is recorded.
// The account itself is named only by an opaque reference the relay tool keeps; no account name lives in this code.
export const PLATFORM_RELAYS = {
 RUTEN: { channel: 'RUTEN_UI', routeKind: 'PUBLIC_QUESTION', host: 'www.ruten.com.tw', path: /^\/item\/\d+\/?$/, maxChars: 250, label: '露天商品問與答' },
 DCARD: { channel: 'DCARD_UI', routeKind: 'PUBLIC_COMMENT', host: 'www.dcard.tw', path: /^\/f\/[A-Za-z0-9_]+\/p\/\d+\/?$/, maxChars: 500, label: 'Dcard 原文留言' },
 CAROUSELL: { channel: 'CAROUSELL_UI', routeKind: 'PLATFORM_CHAT', host: 'tw.carousell.com', path: /^\/p\/[^/]+-\d+\/?$/, maxChars: 500, label: '旋轉拍賣聊聊' },
 SHOPEE: { channel: 'SHOPEE_UI', routeKind: 'PLATFORM_CHAT', host: 'shopee.tw', path: /^\/[^/]+-i\.\d+\.\d+\/?$/, maxChars: 500, label: '蝦皮聊聊' },
 THREADS: { channel: 'THREADS_UI', routeKind: 'PUBLIC_COMMENT', host: 'www.threads.com', path: /^\/@[A-Za-z0-9._]{1,60}\/post\/[A-Za-z0-9_-]{5,40}\/?$/, maxChars: 500, label: 'Threads 串文回覆' },
} as const;
export type PlatformRelayKey = keyof typeof PLATFORM_RELAYS;
export const PLATFORM_CHANNELS: string[] = Object.values(PLATFORM_RELAYS).map(p => p.channel);
const ACCOUNT_REF = /^[a-z]+:[A-Za-z0-9._-]{1,40}$/;
const cleanUrl = (value: unknown) => { try { const u = new URL(String(value)); return u.protocol === 'https:' && !u.username && !u.password && !u.port && !u.search && !u.hash ? u : null; } catch { return null; } };
// The platform an item's own page belongs to, or null (Facebook, LINE and anything else are not platform relays).
export function platformOf(sourceUrl: unknown): PlatformRelayKey | null {
 const u = cleanUrl(sourceUrl); if (!u) return null;
 return (Object.keys(PLATFORM_RELAYS) as PlatformRelayKey[]).find(k => PLATFORM_RELAYS[k].host === u.hostname && PLATFORM_RELAYS[k].path.test(u.pathname)) ?? null;
}
// A route that asks on the item's own page: same URL as the item, the channel and kind of that platform, our account.
export function platformRoute(route: any, sourceUrl: string): boolean {
 const key = platformOf(sourceUrl); if (!key || !route || typeof route !== 'object') return false;
 const p = PLATFORM_RELAYS[key];
 return route.channel === p.channel && route.routeKind === p.routeKind && route.publicRouteUrl === sourceUrl && typeof route.actingAccountRef === 'string' && ACCOUNT_REF.test(route.actingAccountRef) && route.actingAccountRef.startsWith(key.toLowerCase() + ':');
}
export function platformMessagePayload(route: any, sourceUrl: string, title?: unknown, questions?: unknown, queue?: CommentQueue | null) {
 if (!platformRoute(route, sourceUrl)) throw new Error('BOUND_ACTIVE_PLATFORM_ROUTE_REQUIRED');
 const key = platformOf(sourceUrl)!, p = PLATFORM_RELAYS[key];
 return { platform: key, channel: p.channel, routeKind: p.routeKind, label: p.label, actingAccountRef: route.actingAccountRef, postUrl: sourceUrl, maxChars: p.maxChars, requiresNormalUiAndReadback: true, ...boundedCommentText(title, questions, p.maxChars, queue) };
}
// What the relay tool reads to know which platforms this server accepts.
export const platformRelayIdentity = () => (Object.keys(PLATFORM_RELAYS) as PlatformRelayKey[]).map(k => ({ platform: k, channel: PLATFORM_RELAYS[k].channel, routeKind: PLATFORM_RELAYS[k].routeKind, host: PLATFORM_RELAYS[k].host, maxChars: PLATFORM_RELAYS[k].maxChars, label: PLATFORM_RELAYS[k].label, accountRefPrefix: k.toLowerCase() + ':' }));
// The channel names a client can read in a buyer's room (it only checks the name, never shows it): clients before
// Web 2.0.861 know the three original names, relay=2 clients (Web 2.0.861–2.0.865, App 2.0.24) also the four platforms
// of 2.0.861, relay=3 clients (Web 2.0.866, App 2.0.25) every platform here. A name a client does not know is sent as
// the Facebook name so the room still opens.
const RELAY2_CHANNELS = ['RUTEN_UI', 'DCARD_UI', 'CAROUSELL_UI', 'SHOPEE_UI'];
export type RelayLevel = 0 | 2 | 3;
export const relayLevel = (value: unknown): RelayLevel => value === '3' ? 3 : value === '2' ? 2 : 0;
export const buyerChannel = (channel: unknown, level: RelayLevel) => typeof channel === 'string' && PLATFORM_CHANNELS.includes(channel) && (level === 0 || level === 2 && !RELAY2_CHANNELS.includes(channel)) ? 'FACEBOOK_UI' : channel;
