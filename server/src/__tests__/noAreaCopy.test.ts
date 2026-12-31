import { shownFacts, shownProducts, shownSummary } from '../lib/noAreaCopy';

const OLD = '未提供地區，面交地點需聯絡賣家；寄送不受影響。', ASK = '賣家沒寫地區，能不能寄送、在哪面交請先問賣家。', CHECKED = '看過原貼文，賣家沒寫地區；能不能寄送、在哪面交請先問賣家。', NEW = '地區請看原貼文，能不能寄送、在哪面交請先問賣家。';
it.each(['二手社團出售商品，賣家標價700元。', '二手社團出售商品，賣家標價1,200元。', '二手社團出售商品，賣家未標價。', '二手社團贈送物品，原貼文免費贈送。',
    'Dcard 看板出售商品，賣家標價160元。', 'Dcard 看板出售商品，賣家未標價。', 'Dcard 看板贈送物品，作者免費贈送。',
    'Threads 串文出售商品，賣家標價99.5元。', 'Threads 串文出售商品，賣家未標價。', 'Threads 串文贈送物品，作者免費贈送。',
])('replaces what a tool wrote whole: %s', opening => {
    expect(shownSummary(opening + OLD)).toBe(opening + NEW);
    expect(shownSummary(opening + ASK)).toBe(opening + NEW);
    expect(shownSummary(opening + NEW)).toBe(opening + NEW);
    // Somebody read the post for it: the only case in which we may say so.
    expect(shownSummary(opening + CHECKED)).toBe(opening + CHECKED);
});
it.each([OLD, ASK, '自取優先。' + OLD, '自取優先。' + ASK, '二手社團出售商品，賣家標價700元。賣家寫的取貨地點：內壢自取。能不能寄送、詳細地點請先問賣家。', '二手社團出售商品，賣家標價700元。' + OLD + '可刷卡', '賣家說：二手社團出售商品，賣家標價700元。' + OLD, '二手社團出售商品，賣家標價700元。\n' + OLD,
    '二手社團出售商品，賣家標價700元；面交優先。' + OLD, '寄送不受影響', '賣家未指定面交地點，請私訊賣家洽詢、自取。', '自取優先。賣家未指定面交地點，請私訊賣家洽詢、自取。', '',
])('leaves every other text as it is: %s', text => expect(shownSummary(text)).toBe(text));

// 「板橋新埔自取」 was in the post while the page said the seller had named no place (2026-12-31).
it('sends the buyer to the original post for the meeting place instead of saying the seller named none', () => {
    const opening = '二手社團出售商品，賣家標價500元。', meetup = '賣家未指定面交地點，請私訊賣家洽詢、自取。', shown = '面交地點請看原貼文，或先問賣家。', item = { kind: 'source' as const, description: opening + meetup };
    expect(shownProducts([{ ...item, canonicalUrl: 'https://www.facebook.com/groups/1/posts/2' }, { ...item, canonicalUrl: null }]).map(p => p.description)).toEqual([opening + shown, opening + '面交地點未提供，請先問賣家。']);
    const member = { kind: 'listing' as const, description: opening + meetup, canonicalUrl: null };
    expect(shownProducts([member])[0]).toBe(member);
    const map = '地圖位置只是新北市的概略示意，不是取貨點';
    for (const from of ['', '地區依社團「板橋二手 買賣」名稱／介紹推定；']) {
        const facts = Object.freeze({ priceText: '500', locationRelation: `${from}賣家未指定面交地點；${map}，請私訊賣家洽詢、自取。` });
        expect(shownFacts(facts)).toEqual({ priceText: '500', locationRelation: `${from}${map}；${shown}` });
    }
    const said = { locationRelation: `賣家寫的取貨地點：板橋新埔自取；${map}。` };
    expect(shownFacts(said)).toBe(said);
});

it('changes only the two sentences the tools wrote about the place, in a copy', () => {
    const end = '不放上地圖，面交地點需聯絡賣家，寄送不受影響。', asked = '不放上地圖，能不能寄送、在哪面交請先問賣家。', shown = '沒有核對到賣家寫的地區，請看原貼文；' + asked;
    for (const last of [end, asked]) for (const start of ['社團名稱與介紹都沒有單一地區，貼文也沒寫；', '原帖未提供單一地區；']) {
        const facts = Object.freeze({ priceText: '700', locationRelation: start + last });
        expect(shownFacts(facts)).toEqual({ priceText: '700', locationRelation: shown });
    }
    for (const locationRelation of [end, shown, '看過原貼文，賣家沒寫地區；' + asked, '賣家說' + end, '概略位置，非取貨點。']) { const facts = { locationRelation }; expect(shownFacts(facts)).toBe(facts); }
    expect(shownFacts(null)).toBeNull();
});
it('never touches a member listing or a partner product, nor the products it is given', () => {
    const text = '二手社團出售商品，賣家標價700元。' + OLD, items = (['listing', 'external', 'source'] as const).map(kind => Object.freeze({ kind, description: text, canonicalUrl: kind === 'listing' ? null : 'https://www.facebook.com/groups/1/posts/2' }));
    expect(shownProducts(items).map(p => p.description)).toEqual([text, text, '二手社團出售商品，賣家標價700元。' + NEW]);
    expect(items[2].description).toBe(text);
    // Nobody is sent to an original post that is not there.
    expect(shownProducts([{ ...items[2], canonicalUrl: null }])[0].description).toBe('二手社團出售商品，賣家標價700元。地區未提供，能不能寄送、在哪面交請先問賣家。');
});
it('puts an ordinary space between the day and the time, in a copy', () => {
    const facts = Object.freeze({ priceText: '700', originalDateLabel: '約2026/12/09\u200923:11～2026/12/09\u200923:13（台北時間，依 FB 相對時間推算）' });
    expect(shownFacts(facts)).toEqual({ priceText: '700', originalDateLabel: '約2026/12/09 23:11～2026/12/09 23:13（台北時間，依 FB 相對時間推算）' });
});
it.each([['Facebook 社團貼文', '貼文'], ['Dcard 看板貼文', '貼文'], ['Threads 串文', '串文']])('says in plain words that we compiled it from %s, in a copy', (from, post) => {
    const facts = Object.freeze({ sourceAccessNotice: `來源為公開 ${from}，賣家未授權轉載、庫存未確認，請以原${post}為準。` }), shown = { sourceAccessNotice: `這是從公開的 ${from}整理的，不是賣家自己刊登。有沒有貨，請以原${post}為準。` };
    expect(shownFacts(facts)).toEqual(shown); expect(shownFacts(shown)).toBe(shown);
});
it('leaves another source\'s notice as it is', () => {
    for (const sourceAccessNotice of ['公開社團原帖；可能需登入，原帖資訊不是即時庫存。', '賣家說：來源為公開 Threads 串文，賣家未授權轉載、庫存未確認，請以原串文為準。']) { const facts = { sourceAccessNotice }; expect(shownFacts(facts)).toBe(facts); }
});
