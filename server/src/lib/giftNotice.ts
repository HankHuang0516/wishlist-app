// The words of a 贈物通知 (giftWatch.ts), shared by the push sender (pushOutbox.ts) and the email digest.
import { giftZone } from './discoveryCatalog';

const saved = (delivery: unknown): Record<string, any> => delivery && typeof delivery === 'object' && !Array.isArray(delivery) ? delivery as Record<string, any> : {};

// The page of one product on the website, the same address a share uses (mobile/shared/shareText.ts productSharePath):
// /products/source/<id>, /products/external/<id> or /listings/<id>. The catalogue's own detailPath is an internal
// explore query the web page does not open (Hank 2026-12-01: a gift email link showed 「探索連結參數不正確」), so a
// message never links it.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function productPagePath(productKey: string): string | null {
  const m = /^(source|external|listing):(.+)$/.exec(productKey);
  if (!m || !UUID.test(m[2])) return null;
  return m[1] === 'listing' ? '/listings/' + m[2] : '/products/' + m[1] + '/' + m[2];
}
export const giftTypeLabel = (type: string) => giftZone.children.find(c => c.id === type)?.label ?? '贈物';
// asked: how many of these gifts 新贈物自動代問 asked about for this person (giftRound.ts autoAskGift).
export function giftPushText(count: number, newest: { type: string; title: string }, asked = 0) {
  const title = [...newest.title].slice(0, 40).join('');
  return count === 1 ? `贈物專區有新的${giftTypeLabel(newest.type)}：${title}${asked ? '。已送出代問請求' : ''}`
    : `贈物專區有 ${count} 件你關注的新贈物，包括「${title}」${asked ? `，已幫你送出 ${asked} 件代問請求` : ''}`;
}

// A room in a gift round (giftRound.ts).
/** What a buyer sees of the round (only clients asking with relay=2 read it). */
export function giftView(room: { id: string; delivery: unknown }) {
  const d = saved(room.delivery), round = d.giftRound;
  if (d.giftDraw) return { giftRound: { status: d.giftDraw.winner === room.id ? 'WON' : 'NOT_DRAWN', entrants: d.giftDraw.entrants.length, drawnAt: d.giftDraw.drawnAt } };
  if (d.giftLate) return { giftRound: { status: 'QUEUED_AFTER_DRAW', entrants: null, drawnAt: null } };
  if (round) return { giftRound: { status: 'QUEUED', entrants: Array.isArray(round.entrants) ? round.entrants.length : null, drawnAt: null } };
  return {};
}
/** The words of a GIFT_ROUND notice for this room. */
export function giftRoundText(title: string, room: { id: string; delivery: unknown }) {
  const v = giftView(room).giftRound, item = '「' + [...title.replace(/^來源線索：/, '')].slice(0, 30).join('') + '」';
  if (!v) return null;
  return v.status === 'WON' ? `你抽中了${item}！打開 Wishlist 看贈送者的回覆，盡快聯絡取件。`
    : v.status === 'NOT_DRAWN' ? `${item}這次沒抽中，共 ${v.entrants} 人排隊。`
    : v.status === 'QUEUED_AFTER_DRAW' ? `${item}已有人排隊，贈送者已選好人，這次沒有幫你代問。`
    : `${item}已有人排隊，已幫你加入抽籤；贈送者答應給之後會抽出一位。`;
}

