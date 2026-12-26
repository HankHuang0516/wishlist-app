// An AI draft lists what the seller still has to check (「賣家待確認：單售或整批、尺寸重量…」). That list is for the seller, before
// the listing goes up; a buyer who reads it learns only that nobody checked. It is kept apart from the public description:
// lib/listingAiDraft.ts moves it into the draft's own list, and lib/listingRules.ts leaves it out of what is published.
// Only the label starts such a passage; a seller's own 「功能請面交時確認」 stays.
const seller = '賣家待確認|待賣家確認|[需須請]賣家確認';
const label = (names: string) => new RegExp(
    `(^|[\\n。！？!?；;])[ \\t]*[【（(\\[]?(?:${names})(?:的?(?:事項|項目|部分|內容))?(?:[】）)\\]][ \\t]*[：:]?|[ \\t]*[：:])`);
const SELLER_LABEL = label(seller), DRAFT_LABEL = label(`${seller}|待確認`);

/** Where the passage after a label ends: its sentence and the questions that follow it on the line, or, when the label
 *  stands on a line of its own, the lines up to the next empty one. */
function passage(after: string): number {
    const line = after.split('\n', 1)[0];
    if (!line.trim()) {
        const empty = after.slice(line.length + 1).search(/\n[ \t]*(?:\n|$)/);
        return empty < 0 ? after.length : line.length + 1 + empty;
    }
    let end = 0;
    for (const sentence of line.match(/[^。！？!?]+[。！？!?]*/g) ?? [line]) {
        if (end && !/是否|確認|[？?]/.test(sentence)) break;
        end += sentence.length;
    }
    return end;
}

function split(text: string, start: RegExp): { description: string; checks: string[] } {
    const passages: string[] = [];
    let rest = text;
    for (let found = start.exec(rest); found; found = start.exec(rest)) {
        const from = found.index + found[0].length, end = from + passage(rest.slice(from));
        passages.push(rest.slice(from, end));
        rest = rest.slice(0, found.index + found[1].length) + rest.slice(end);
    }
    if (!passages.length) return { description: text, checks: [] };
    const checks = passages.flatMap(value => value.match(/(?:[（(][^）)]*[）)]|[^、；;。！!？?\n])+/g) ?? [])
        .map(value => value.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, '').trim()).filter(Boolean);
    return { description: rest.replace(/\n{3,}/g, '\n\n').trim(), checks };
}

/** What is published: the description without the seller's own to-check list. */
export const publicListingDescription = (text: string) => split(text, SELLER_LABEL).description;

// The model describes the picture (「畫面中為三盞…」); the buyer reads about the item.
const aboutThePicture = /^(?:這張|此|本)?(?:畫面|圖片|照片|圖像|影像|相片|圖)(?:中|裡|內|上)?的?(?:主要)?(?:為|是|可見|可看到|看到|顯示|呈現|有)/;

/** An AI draft's text, as the item's description and the seller's list. */
export function splitDraftDescription(text: string) {
    const { description, checks } = split(text, DRAFT_LABEL);
    return { description: description.replace(aboutThePicture, '').trim() || description, checks };
}
