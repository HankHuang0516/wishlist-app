// The same rule in both places: the website and the App (mobile/shared/sourceDescription.ts) and the share preview
// (server/src/lib/sourceDescription.ts). Each is held to the same cases, shared/source-description-cases.json; change both together.
// Collected descriptions carry the collector's own notes (「購買按鈕可見，未獨立驗貨」). They say how an item was checked, not what it
// is, so they are left out where a description is shown; the stored text stays as it is. A note is a whole clause between marks:
// the seller's 「按鈕正常」 is not one. The last two are what the page itself says next to the price and the area.
const note = /(^|[，；、。\s])(?:購買按鈕可見|未獨立驗貨|未驗貨(?:、庫存未確認)?|商品所在地僅為來源標示|面交與庫存須至原賣場確認)(?=[，；、。]|$)/g;

// The condition a marketplace shows in English, collected as a clause of its own (「Used；二手八成新」): in Chinese, or left out
// when the rest already says it.
const conditions: Record<string, [string, RegExp]> = {
    'brand new': ['全新', /全新/], 'like new': ['近全新', /近全新/], 'lightly used': ['輕微使用痕跡', /輕微使用痕跡/],
    'well used': ['有使用痕跡', /使用痕跡/], 'heavily used': ['使用痕跡明顯', /使用痕跡明顯|明顯使用痕跡/], used: ['二手', /二手/],
};
const condition = /(^|[，；、。\n])(brand new|like new|lightly used|well used|heavily used|used)(?=[，；、。]|$)/gi;

export function sourceDescription(text: string) {
    return text.replace(note, '$1')
        .replace(condition, (all: string, before: string, label: string, at: number, whole: string) => {
            const [shown, said] = conditions[label.toLowerCase()];
            return before + (said.test(whole.slice(at + all.length)) ? '' : shown);
        })
        // What the notes stood between, and the 「。。」 some collected texts already had.
        .replace(/[，；、。]{2,}/g, marks => marks.includes('。') ? '。' : marks[0])
        .replace(/^[，；、。\s]+|[，；、\s]+$/g, '');
}
