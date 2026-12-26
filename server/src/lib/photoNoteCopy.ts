// The listing tools join a note about the photos into a public reference's description, and the notes often hold our own
// word for "this photo is attached to the record": 綁定. A buyer reads 「原頁 3 張，已綁定」 or 「第 3 張為紅色別款不綁」 and
// cannot know what it means. The stored text stays (hashes, inquiries and price evidence are bound to it); the words are
// taken out where an answer leaves for a buyer. What the photos show is kept in plain words, and so is a photo of another
// variant, because it says what is not for sale. A photo we do not show (a shop's map, an advert) is not mentioned, and
// a statement that still holds a word of ours after all this is left out rather than guessed at.

// Only what our tools composed: a description (the platform and price line, the note, and the closing line they all end
// with) and the notice under it, which repeats the note.
const TOOL_TEXT = /^(?:(?:旋轉拍賣|露天直購|蝦皮二手)商品，標價|(?:旋轉拍賣|露天|蝦皮)公開(?:直購)?商品；)/, CLOSING = /(?:商品所在地僅為來源標示；)?面交與庫存須至原賣場確認。$/;
// 綁定 or 不綁 as we use it: at the end of a statement. The seller's own words are not ours: 綁帶, 特殊款需綁購, 不綁約,
// 無法綁定悠遊卡, 已解除綁定, 帳號未綁定.
const OURS = '(?<!解除|無法|[可能需須要]|ID|帳號|帳戶|手機|門號|裝置)', END = '(?=\\s*(?:$|[，；：、（）]|\\d+\\s*張))';
const BOUND = new RegExp(`${OURS}(?:不綁|綁定)${END}`), LEFT_OUT = new RegExp(`${OURS}不綁${END}`);
const PHOTO = /照|圖|張|實拍/;
/** The many ways the notes say the same two things, as one: 不綁 for a photo that is left out, 綁定 for one that is shown. */
const oneWording = (text: string) => text
    .replace(new RegExp(`${OURS}[不未]綁(?:定|為|入)?(?:本件|本?商品照?片?|本商品)?(?=\\s*(?:$|[，；：、（）]))`, 'g'), '不綁')
    .replace(/依[^，；（）]{1,12}規則不綁/g, '不綁').replace(/排除(?:綁定)?(?=$|[，；（）])/g, '不綁').replace(/(?:保留(?:分類)?但|但)(?:並)?不綁/g, '不綁')
    .replace(/綁定(?:本件|本?商品)(?=$|[，；（）])/g, '綁定').replace(/，?(?:列為|標為|以)規格圖?(?=綁定)/g, '，').replace(/[，]?列為規格圖?(?=$|[，；）])/g, '')
    .replace(/列?(?:ADVERTISEMENT|AD(?=不綁))/g, '廣告').replace(/（(?:ITEM_\w+|SAME_ITEM)）/g, '').replace(/(?:包裝)?ITEM_PACKAGING/g, '包裝').replace(/（OTHER_VARIANT，/g, '（其他款，')
    .replace(/（[^（）]*(?:目視|規則)[^（）]*）/g, '').replace(/（(?:已|全部)?綁定）/g, '').replace(/，照樣綁定(?=）)/g, '').replace(/經目視/g, '').replace(/（([^（）]*)標為規格圖）/g, '（含$1）');
const ALL = '(?:本件|並|已|皆|均|都|全部|全數)*';
const ONLY_BOUND = new RegExp(`^(?:其餘|共|依原頁順序)?(?:\\s*\\d+\\s*張)?${ALL}綁定(?:\\s*\\d+\\s*張)?$`);
const ONLY_LEFT_OUT = new RegExp(`^(?:${ALL}|屬|列|為|廣告|(?:不公開|不屬本件)、|(?:保守)?標為其他款式?)*不綁$`);
// A remark that belongs to the photo named before it: 第 4 張為街景圖，非商品，不綁.
const GOES_ON = /^(?:與|和|非|無法|不是|不屬|顏色)/;
// Remarks on how the photos were collected, not on what they show.
const COLLECTING = /目視確認$|個人聯絡資訊$|^已?(?:全部|全數|全組|完整|逐張|已)*(?:保存|留存|檢視)+$|分開(?:綁定)?$|完全相同|不重複|張不同照片|^(?:其餘|共)?\s*\d+\s*張$|^標\s?(?:包裝|規格|[A-Z_]+)$|^不能當[作成]本/;
// Photos that say nothing about the product: the shop, its map, its general notices.
const NOT_THE_PRODUCT = /^(?:另\s*)?(?:[第後前]|最後)?[^，]{0,12}(?:門市|店面|街景|面交地?點?|地圖|廣告|購買須知|購物告示)/;
// Another variant of the product. 非本件實拍 and 非本件實物 are about how the photo was taken.
const OTHER_VARIANT = /[別他][款色件]|他色款|其他(?:款|型號|顏色|尺寸|色|賞|規格)|另一(?:款|本|件|色|冊)|非本件(?!實)|[紅橙黃綠藍紫黑白灰粉棕金銀米]色款|無缺角款|不同(?:配色|款|圖案)|顏色.{0,8}不同|其他商品|與本件.{0,8}不同/;
// What must not be left in a rewritten statement.
const OUR_WORDS = /綁|來源|目視|檢視|留存|保存|像素|短邊|\dpx|極小|小縮圖|低解析|內容重複|收件資料|街景|面交(?:地點|示意|說明)|須知|通用|其他書|排除|[A-Z]+_[A-Z]+|（）/;
const N = '[\\d一二兩三四五六七八九十]+', TO = '\\s*[–~至-]\\s*';

/** Splits at a mark that is not inside （ ）. */
function split(text: string, mark: string) {
    const out = ['']; let depth = 0;
    for (const c of text) {
        if (c === '（') depth++; else if (c === '）') depth = Math.max(0, depth - 1);
        if (c === mark && !depth) out.push(''); else out[out.length - 1] += c;
    }
    return out.map(s => s.trim()).filter(Boolean);
}
const clean = (piece: string) => piece.replace(/已?不綁/g, '').replace(new RegExp(`${ALL}綁定(?:\\s*\\d+\\s*張)?`, 'g'), '').replace(/^[：、]/, '').trim();
function notForSale(piece: string) {
    const said = clean(piece).replace(HEADER, '').replace(/^(?:另有|其餘為)/, ''), at = /^(?:賣家)?((?:前|後|最後|第)?\s*[\d一二兩三四五六七八九十、–~-]+\s*張)(?:照片|圖)?(為|是|含)?(.+)$/.exec(said);
    if (!at) return `原賣場還有${said.replace(/(照片|圖)為/, '$1，是')}，不在這次販售內`;
    return `原賣場${/^\d/.test(at[1]) ? '還有 ' : ''}${at[1]}照片${at[2] === '含' ? '含' : at[2] ? '是' : '：'}${at[3]}，不在這次販售內`;
}
/** One statement (between ；): what it says about the photos we show, then about another variant. */
function statement(text: string): string[] {
    const kept: string[] = [], other: string[] = [];
    // 第 2 張為色卡拼圖、第 10 張為他色款: each photo on its own
    const leaveOut = (piece: string, why = '') => piece.split(/、(?=第)/).forEach(photo => { if (OTHER_VARIANT.test(photo + why) && !/推薦/.test(photo)) other.push(notForSale(photo)); });
    for (let piece of split(text, '，')) {
        const note = /（([^（）]*)）$/.exec(piece);
        if (note && LEFT_OUT.test(note[1])) {
            const before = piece.slice(0, note.index), why = note[1].replace(/，?[^，]*$/, ''), last = /^(.*)、((?:第|另)[^、]*)$/.exec(before);
            if (/張/.test(why)) { leaveOut(why); piece = before; }                                        // 實拍（第 5 張為示意圖，不綁）
            else if (last) { leaveOut(last[2], why); piece = last[1]; }                                    // 第 1 張實拍、第 2 張地圖（廣告，不綁）
            else if (/^(?:另|第|後)/.test(before) || !/[與和及、]/.test(before)) { leaveOut(before, why); continue; } // 另含海報（不綁）
            else piece = before.replace(/(?:一張)?[與和及、][^與和及、]*$/, '');                            // 實拍與示意圖（不綁）
        }
        if (ONLY_LEFT_OUT.test(piece)) {
            const all = /[皆均都]|標為/.test(piece), group: string[] = [];
            while (kept.length && (!group.length || GOES_ON.test(group[0]) || all && !/^照片/.test(kept[kept.length - 1]))) group.unshift(kept.pop()!);
            if (/標為/.test(piece) && group.length) other.push(notForSale(group[0])); else if (group.length) leaveOut(group.join('，'));
            continue;
        }
        if (LEFT_OUT.test(piece)) {
            const named = clean(piece);
            if (kept.length && named && kept[kept.length - 1].includes(named)) { // 照片含宣傳圖與實拍，宣傳圖不綁
                const rest = kept.pop()!.replace(/^照片[含為]/, '').split(/[與和及、]/).filter(part => !part.includes(named));
                if (rest.length) kept.push('照片為' + rest.join('與'));
            }
            leaveOut(piece); continue;
        }
        const said = clean(piece);
        if (ONLY_BOUND.test(piece) || COLLECTING.test(piece) || COLLECTING.test(said)) continue;
        if (said.startsWith('（') && kept.length) kept[kept.length - 1] += said; else if (said) kept.push(said);
    }
    return [kept.filter(said => !NOT_THE_PRODUCT.test(said)).join('，'), ...other];
}
const SAVED = '(?:已|全數|全部|完整|全組|逐張|保存|留存|檢視|目視)*';
const HEADER = new RegExp(`^(?:(?:完整)?${SAVED}\\s*\\d+\\s*張?來源(?:照片|圖)${SAVED}|完整\\s*\\d+\\s*[張圖](?:皆|均)?${SAVED}|(?:原頁|原帖|來源|頁面)\\s*(?:共|僅|完整)?\\s*\\d+\\s*[張圖]${SAVED}中?(?:並)?)(?:商品)?(?:照片|圖片|照|圖)?\\s*[，：]?\\s*`);
/** 原頁 4 張皆為本件實拍 → 照片皆為本件實拍: what the photos show, without how many the source page had. */
const opening = (text: string) => text.replace(HEADER, '照片：').replace(/原頁/g, '原賣場')
    .replace(/^照片：(?=皆|為|是|都|全部|全為|均|含|（)/, '照片').replace(/^照片(?:：|（[^（）]*重複[^（）]*）)?$/, '')
    .replace(/^照片（含([^（）]*)）$/, '照片含$1').replace(/^(?=[全皆均]為)/, '照片')
    .replace(/^(?:照片：)?(?:\s*\d+\s*張|全數)?((?:商品|本件|本機|本品|本書)?實拍)(?:圖|照)?(?=$|，|（)/, '照片為$1');
/** 「前 6 張為商品圖」 and 「其餘為實拍」 only made sense next to the photos that are left out. */
function withoutCount(said: string[]) {
    const counted = said.map((s, i) => ({ i, n: (s.replace(/（[^（）]*）/g, '').match(/(?:第|前|後|其餘)[^，（）、]*張|其餘|\d[–~-]\d|\d+\s*張|、\d+(?=[\u4e00-\u9fff])/g) ?? []).length })).filter(x => x.n && !said[x.i].startsWith('原賣場'));
    const named = said.map((s, i) => i ? s : s.replace(/^(?=\d+(?:[–~-]\d+)?[\u4e00-\u9fff])/, '照片：'));
    if (counted.length > 1 || counted[0]?.n > 1) return named;
    const alone = new RegExp(`^(?:照片：?)?\\s*(?:前\\s*${N}\\s*張|其餘(?:\\s*${N}\\s*張)?|第?\\s*[1一]${TO}${N}\\s*張?|\\d+\\s*張)(?:照片)?`);
    return said.map((s, i) => counted.length && counted[0].i !== i ? s
        : s.replace(new RegExp(alone.source + '(?=為|皆為|是)'), '照片').replace(new RegExp(alone.source + '\\s*(?=[^\\d\\s為皆是，；、])'), '照片：').replace(/^(?:照片：)?1(?=[\u4e00-\u9fff])(?![張個組盒套本冊件片瓶款隻雙對年月日號])/, '照片：'));
}

const DIGITS = '一二三四五六七八九十';
/** The photo numbers a text names: 第 2、4-6 張 → 2, 4, 5, 6. */
const numbers = (text: string) => [...text.matchAll(/(第|前)\s*([\d一二三四五六七八九十、–~\s-]+)張/g)].flatMap(([, word, list]) => list.split('、').flatMap(part => {
    const [from, to = from] = part.split(/[–~-]/).map(n => Number(n) || DIGITS.indexOf(n.trim()) + 1);
    return Array.from({ length: Math.min(Math.max(to - from + 1, 0), 50) }, (_, i) => from + i).concat(word === '前' ? Array.from({ length: Math.min(from, 50) }, (_, i) => i + 1) : []);
}));
/** 第 2 張為封裝盒照 counts the source page's photos. When one before it is not shown here, the number points at the wrong
 *  photo, so a lone number goes: 照片含封裝盒照 is true whatever else there is. With several, the numbers tell the photos
 *  apart, and which is which cannot be known from the text: they stay. */
function withoutShiftedNumber(said: string[], note: string) {
    const own = said.filter(s => !s.startsWith('原賣場')), shown = numbers(own.join('；')), last = Math.max(...shown);
    const missing = numbers(note).some(n => !shown.includes(n) && n < last), at = said.findIndex(s => !s.startsWith('原賣場') && numbers(s).length);
    if (!missing || at < 0 || own.join('；').match(/[第前]\s*[\d一二三四五六七八九十][^，；張]*張/g)?.length !== 1) return said;
    return said.map((s, i) => i === at ? s.replace(/^(?:照片：)?第[^，；張（]*張(?:照片)?為/, '照片含') : s);
}

/** One sentence of a description. Anything that is not our own note about the photos comes back as it is. */
function sentence(text: string): string {
    if (/^(?:全部|全數)綁定$/.test(text)) return '';
    const note = oneWording(text);
    if (!BOUND.test(note) || !PHOTO.test(note)) return text;
    const said = withoutCount(split(note, '；').flatMap(part => statement(part).map(opening)).filter(s => s && !OUR_WORDS.test(s)));
    return withoutShiftedNumber(said, note).join('；');
}
/** A public reference's description or notice without our own words for its photos. */
export function plainPhotoNote(text: string) {
    if (!text.includes('綁') || !TOOL_TEXT.test(text)) return text;
    const closing = CLOSING.exec(text)?.[0] ?? '', own = text.slice(0, text.length - closing.length);
    const shown = own.replace(/[^。\n]+。?/g, whole => {
        const body = whole.replace(/。$/, '').trim(), plain = sentence(body);
        return plain === body ? whole : plain && plain + '。';
    });
    return shown + closing;
}
