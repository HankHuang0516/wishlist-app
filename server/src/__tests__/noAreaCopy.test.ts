import { shownFacts, shownProducts, shownSummary } from '../lib/noAreaCopy';

const OLD = '未提供地區，面交地點需聯絡賣家；寄送不受影響。', NEW = '賣家沒寫地區，能不能寄送、在哪面交請先問賣家。';
it.each(['二手社團出售商品，賣家標價700元。', '二手社團出售商品，賣家標價1,200元。', '二手社團出售商品，賣家未標價。', '二手社團贈送物品，原貼文免費贈送。',
    'Dcard 看板出售商品，賣家標價160元。', 'Dcard 看板出售商品，賣家未標價。', 'Dcard 看板贈送物品，作者免費贈送。',
    'Threads 串文出售商品，賣家標價99.5元。', 'Threads 串文出售商品，賣家未標價。', 'Threads 串文贈送物品，作者免費贈送。',
])('replaces what a tool wrote whole: %s', opening => {
    expect(shownSummary(opening + OLD)).toBe(opening + NEW);
    expect(shownSummary(opening + NEW)).toBe(opening + NEW);
});
it.each([OLD, '自取優先。' + OLD, '二手社團出售商品，賣家標價700元。' + OLD + '可刷卡', '賣家說：二手社團出售商品，賣家標價700元。' + OLD, '二手社團出售商品，賣家標價700元。\n' + OLD,
    '二手社團出售商品，賣家標價700元；面交優先。' + OLD, '寄送不受影響', '二手社團出售商品，賣家標價700元。賣家未指定面交地點，請私訊賣家洽詢、自取。', '',
])('leaves every other text as it is: %s', text => expect(shownSummary(text)).toBe(text));

it('changes only the two sentences the tools wrote about the place, in a copy', () => {
    const end = '不放上地圖，面交地點需聯絡賣家，寄送不受影響。';
    for (const start of ['社團名稱與介紹都沒有單一地區，貼文也沒寫；', '原帖未提供單一地區；']) {
        const facts = Object.freeze({ priceText: '700', locationRelation: start + end });
        expect(shownFacts(facts)).toEqual({ priceText: '700', locationRelation: start + '不放上地圖，能不能寄送、在哪面交請先問賣家。' });
    }
    for (const locationRelation of [end, '賣家說' + end, '概略位置，非取貨點。']) { const facts = { locationRelation }; expect(shownFacts(facts)).toBe(facts); }
    expect(shownFacts(null)).toBeNull();
});
it('never touches a member listing or a partner product, nor the products it is given', () => {
    const text = '二手社團出售商品，賣家標價700元。' + OLD, items = (['listing', 'external', 'source'] as const).map(kind => Object.freeze({ kind, description: text }));
    expect(shownProducts(items).map(p => p.description)).toEqual([text, text, '二手社團出售商品，賣家標價700元。' + NEW]);
    expect(items[2].description).toBe(text);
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
