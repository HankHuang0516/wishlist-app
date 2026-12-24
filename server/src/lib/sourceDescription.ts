// The same rule on both sides: the website (client/src/lib/sourceDescription.ts) and the share preview (server/src/lib/sourceDescription.ts).
// Each is held to the same cases, shared/source-description-cases.json; change both together.
// Collected descriptions carry the collector's own notes (「購買按鈕可見，未獨立驗貨」). They say how an item was checked, not what it
// is, so they are left out where a description is shown; the stored text stays as it is. A note is a whole clause between marks:
// the seller's 「按鈕正常」 is not one.
const note = /(^|[，；、。\s])(?:購買按鈕可見|未獨立驗貨|未驗貨(?:、庫存未確認)?)(?=[，；、。]|$)/g;

export function sourceDescription(text: string) {
    return text.replace(note, '$1')
        // What the notes stood between, and the 「。。」 some collected texts already had.
        .replace(/[，；、。]{2,}/g, marks => marks.includes('。') ? '。' : marks[0])
        .replace(/^[，；、。\s]+|[，；、\s]+$/g, '');
}
