import { readListingAiDraft, validListingAiDraft } from '../lib/listingAiDraft';

const sample = { recognizable: true, name: '黑色小型相機', description: '可見黑色機身、鏡頭與背面螢幕；功能與型號仍需賣家確認。',
    category: 'electronics', brand: null, condition: null, estimatedPriceLowTwd: 800, estimatedPriceHighTwd: 2000,
    priceBasis: '僅依圖片外觀粗估，未查詢即時成交價格', evidence: ['可見鏡頭', '可見螢幕'], uncertainties: ['功能未驗證'], confidence: 0.86 };

describe('seller-owned photo AI draft validation', () => {
    it('keeps a bounded suggestion and a clearly estimated price range', () => {
        expect(validListingAiDraft(sample)).toMatchObject({ title: sample.name, category: 'electronics', brand: null,
            condition: null, estimatedPriceLowTwd: 800, estimatedPriceHighTwd: 2000, source: 'MINIMAX_CODE_VISION' });
    });
    it('does not turn missing or implausible prices into sale prices', () => {
        expect(validListingAiDraft({ ...sample, estimatedPriceLowTwd: null, estimatedPriceHighTwd: 9999 })).toMatchObject({ estimatedPriceLowTwd: null, estimatedPriceHighTwd: null });
        expect(validListingAiDraft({ ...sample, estimatedPriceLowTwd: 1, estimatedPriceHighTwd: 9999 })).toMatchObject({ estimatedPriceLowTwd: null, estimatedPriceHighTwd: null });
    });
    it('rejects unrecognizable or unsupported descriptions', () => {
        expect(validListingAiDraft({ ...sample, recognizable: false })).toBeNull();
        expect(validListingAiDraft({ ...sample, evidence: [] })).toBeNull();
        expect(validListingAiDraft({ ...sample, confidence: 0.2 })).toBeNull();
    });
    const lamp = '畫面中為三盞黃銅桌燈，燈罩邊緣有細小刮痕。底座貼著絨布。賣家待確認：出售方式（單售或整批、可議）、各尺寸重量、燈泡是否會亮。';
    it('keeps what the seller has to check out of the description, in the list only the seller sees', () => {
        expect(validListingAiDraft({ ...sample, description: lamp, uncertainties: ['各尺寸重量', '產地'] })).toMatchObject({
            description: '三盞黃銅桌燈，燈罩邊緣有細小刮痕。底座貼著絨布。',
            uncertainties: ['出售方式（單售或整批、可議）', '各尺寸重量', '燈泡是否會亮', '產地'] });
    });
    it('does so for a draft stored before, and leaves any other as it is', () => {
        const stored = { ...validListingAiDraft(sample)!, description: lamp };
        expect(readListingAiDraft(stored)).toMatchObject({ title: sample.name, description: expect.not.stringMatching(/賣家待確認|畫面中/) });
        expect(readListingAiDraft(validListingAiDraft(sample))).toEqual(validListingAiDraft(sample));
        expect(readListingAiDraft(null)).toBeNull();
    });
    it('still has a description when the model wrote only things to check', () => {
        expect(validListingAiDraft({ ...sample, description: '賣家待確認：型號、功能是否正常、有沒有配件、保固還剩多久' })).toMatchObject({ description: '可見鏡頭、可見螢幕' });
    });
});
