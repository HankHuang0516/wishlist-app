import { formatEclawRecognitionNotes } from '../lib/eclawRecognitionQueue';
import { publicWish, publicWishNotes } from '../lib/wishNotes';
import { validMinimaxResult } from '../routes/minimaxRecognitionRoutes';

const minimax = (more: object = {}) => validMinimaxResult({ name: '電風扇', category: '家電', confidence: 0.85, evidence: ['白色扇葉', '底座按鍵'], visibleText: ['SAMPLE'],
    listedPriceTwd: null, uncertainties: ['型號', '尺寸'], ...more })!.notes;
it('keeps what recognition saw and leaves out what it asks the wisher', () => {
    expect(minimax()).toContain('待確認：型號、尺寸');
    expect(publicWishNotes(minimax())).toBe('品類：家電\n可見依據：白色扇葉；底座按鍵\n圖片文字：SAMPLE');
    expect(publicWishNotes(minimax({ category: '' }))).not.toContain('待確認');
});
it('does the same for notes from the EClaw worker', () => {
    const result = { description: '白色電風扇', brand: null, model: null, category: '家電', condition: null, priceLow: null, priceHigh: null, currency: null, priceBasis: null,
        keyFeatures: [], tags: [], confidence: 0.9, uncertainties: ['型號'] } as unknown as Parameters<typeof formatEclawRecognitionNotes>[0];
    expect(publicWishNotes(formatEclawRecognitionNotes(result))).toBe('白色電風扇\n品類：家電');
});
it.each([null, '', '想要白色的', '待確認：要不要買大一號', '想要的款式\n待確認：顏色'])('leaves notes a person wrote as they are: %j', notes => expect(publicWishNotes(notes)).toBe(notes));
it('changes nothing else of the wish', () => expect(publicWish({ id: 7, name: '電風扇', notes: '可見依據：扇葉\n待確認：型號' })).toEqual({ id: 7, name: '電風扇', notes: '可見依據：扇葉' }));
