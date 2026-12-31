import type { DiscoveryProduct } from './discovery';
import { plainPhotoNote } from './photoNoteCopy';

// Until 2026-12-26 our own listing tools wrote 「寄送不受影響」 for a post without an area. No seller said so, and
// published references still hold it. Those rows are not rewritten: their content hash, the buyers' open
// inquiries, the reference prices and the comparison evidence are all bound to the stored text. The sentence is
// replaced where an answer leaves for a buyer instead, and only there.
// From then until 2026-12-31 they wrote 「賣家沒寫地區」 without anyone having read the post for it. Only a text that says
// 「看過原貼文，賣家沒寫地區」 was checked and keeps its words; for the rest the buyer is sent to the original post.
const OLD = '(?:未提供地區，面交地點需聯絡賣家；寄送不受影響。|賣家沒寫地區，能不能寄送、在哪面交請先問賣家。)';
const NEW = '地區請看原貼文，能不能寄送、在哪面交請先問賣家。', NO_POST = '地區未提供，能不能寄送、在哪面交請先問賣家。';
// The whole text has to be one the tools composed (publish-records, dcard-publish and threads-publish .cjs): the platform
// and price line, then the sentence, and nothing else. Anything a person wrote around the same words stays as it is.
const TOOL_TEXT = new RegExp('^((?:(?:二手社團|Dcard 看板|Threads 串文)出售商品，賣家(?:未標價|標價[^。；，]{1,40}元)|二手社團贈送物品，原貼文免費贈送|(?:Dcard 看板|Threads 串文)贈送物品，作者免費贈送)。)' + OLD + '$');
const TOOL_RELATION = /^(?:社團名稱與介紹都沒有單一地區，貼文也沒寫；|原帖未提供單一地區；)不放上地圖，(?:面交地點需聯絡賣家，寄送不受影響|能不能寄送、在哪面交請先問賣家)。$/;
const NEW_RELATION = '沒有核對到賣家寫的地區，請看原貼文；不放上地圖，能不能寄送、在哪面交請先問賣家。';

// The notice the group and forum tools put under a post. 「未授權轉載」 read as if we had taken the product without asking.
const TOOL_NOTICE = /^來源為公開 (Facebook 社團貼文|Dcard 看板貼文|Threads 串文)，賣家未授權轉載、庫存未確認，請以原(貼文|串文)為準。$/;
const PLAIN_NOTICE = '這是從公開的 $1整理的，不是賣家自己刊登。有沒有貨，請以原$2為準。';

/** A public reference's own description, as a buyer reads it. */
export const shownSummary = (text: string, hasPost = true) => plainPhotoNote(text.replace(TOOL_TEXT, (_all, opening: string) => opening + (hasPost ? NEW : NO_POST)));
/** The facts of a public reference, as a buyer reads them. The stored object is never changed. */
export function shownFacts<T>(facts: T): T {
    const said = facts as { locationRelation?: unknown; sourceAccessNotice?: unknown; originalDateLabel?: unknown } | null, relation = said?.locationRelation, notice = said?.sourceAccessNotice, date = said?.originalDateLabel;
    const changed: Record<string, string> = {};
    if (typeof relation === 'string' && TOOL_RELATION.test(relation)) changed.locationRelation = NEW_RELATION;
    const plain = typeof notice === 'string' ? plainPhotoNote(notice.replace(TOOL_NOTICE, PLAIN_NOTICE)) : notice;
    if (typeof plain === 'string' && plain !== notice) changed.sourceAccessNotice = plain;
    // The tools put a thin space (U+2009) between the day and the time; on screen the two run together: 2026/12/0923:11.
    if (typeof date === 'string' && date.includes('\u2009')) changed.originalDateLabel = date.replace(/\u2009/g, ' ');
    return Object.keys(changed).length ? { ...facts, ...changed } : facts;
}
/** Products on their way out to a buyer: last step of an answer, after everything that hashes a description. Only a
 *  public reference can hold a tool's sentence; a member's listing and a partner's product keep their own words. */
export const shownProducts = <T extends Pick<DiscoveryProduct, 'kind' | 'description' | 'canonicalUrl'>>(items: T[]): T[] =>
    items.map(p => p.kind === 'source' ? { ...p, description: shownSummary(p.description, !!p.canonicalUrl) } : p);
