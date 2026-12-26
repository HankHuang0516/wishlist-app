import { filterCondition } from '../lib/discovery';
import { shownFacts, shownProducts, shownSummary } from '../lib/noAreaCopy';
import { plainPhotoNote } from '../lib/photoNoteCopy';

const END = '商品所在地僅為來源標示；面交與庫存須至原賣場確認。';
const stored = (note: string, state = '全新') => `旋轉拍賣商品，標價100元。${state}。${note}${note ? '。' : ''}${END}`;

describe('our own words for a listing\'s photos', () => {
  // Every note is as a tool stored it.
  it.each([
    ['原頁 5 張，已綁定', ''],
    ['來源共2張實拍圖，已全數綁定', '照片為實拍'],
    ['原頁共 2 張本機實拍照（正面、背面），已全數綁定', '照片為本機實拍（正面、背面）'],
    ['原頁 4 張：封面、書本外觀、版權頁、書背，全部綁定；無賣家個人聯絡資訊', '照片：封面、書本外觀、版權頁、書背'],
    ['來源4張完整保存並綁定：封面、書背、書口、版權頁，皆為本書實拍', '照片：封面、書背、書口、版權頁，皆為本書實拍'],
    // The shop's map, its adverts and its general notices are not mentioned.
    ['店面地圖與店面照不綁定；小於300像素的縮圖不綁定', ''],
    ['前三張為商品圖；後兩張為店面地圖與店面照，不綁定', '照片為商品圖'],
    ['照片為賣家實拍，另含電影宣傳海報（未綁定）', '照片為賣家實拍'],
    ['照片含賣家實拍一張與一張廠商示意圖（示意圖未綁定）', '照片含賣家實拍'],
    ['來源3張：第1、2張為商品實拍，第3張為面交地點圖（廣告，不綁定）', '照片：第1、2張為商品實拍'],
    ['來源4張：前3張為本書實拍（封面、封底、書口）綁定；第4張為賣家面交地點街景圖，非商品，未綁定', '照片為本書實拍（封面、封底、書口）'],
    ['來源3張全數保存檢視；2張同專輯包裝ITEM_PACKAGING綁定，1張公共街景面交示意ADVERTISEMENT排除', '照片：同專輯包裝'],
    // Another variant is said in the buyer's words.
    ['照片為賣家商品圖（含規格說明），第 3 張為紅色別款不綁', '照片為賣家商品圖（含規格說明）；原賣場第 3 張照片是紅色別款，不在這次販售內'],
    ['照片為賣家實拍，第2張為其他型號外盒，不綁本件', '照片為賣家實拍；原賣場第2張照片是其他型號外盒，不在這次販售內'],
    ['第1張為750mL官方圖，與本件500ml不同，不綁定', '原賣場第1張照片是750mL官方圖，與本件500ml不同，不在這次販售內'],
    ['照片為賣家實拍，第 2 張為賣家色卡拼圖、第 10 張為他色款，未綁定', '照片為賣家實拍；原賣場第 10 張照片是他色款，不在這次販售內'],
    ['原頁 3 張：1-2 為本商品實拍，第 3 張為賣家其他款式合照（OTHER_VARIANT，不綁定）；7-Eleven 取貨付款／郵寄，新北市', '照片為本商品實拍；原賣場第 3 張照片是賣家其他款式合照，不在這次販售內；7-Eleven 取貨付款／郵寄，新北市'],
    // A number counts the source page's photos: it goes when a photo before it is not shown here, and stays when it still fits.
    ['第 1 張為他處商品圖，不綁定；第 2 張為封裝盒照', '照片含封裝盒照'],
    ['第1張原圖短邊僅250像素不綁定；第2、3張為琴頭細節；後兩張為店面地圖與店面照，不綁定', '照片含琴頭細節'],
    ['前四張為商品宣傳圖未綁定，第五、六張為實拍', '照片含實拍'],
    ['來源9張：第1張為同款多色合照（含其他顏色），不綁定；第2–8張為本品（灰色）實拍已綁定；第9張為面交地點街景，不綁定', '原賣場第1張照片是同款多色合照（含其他顏色），不在這次販售內；照片含本品（灰色）實拍'],
    ['第3張為尺寸規格；第4、5張為賣家店面與地圖廣告，不綁定', '第3張為尺寸規格'],
    ['原頁 6 張：第 6 張為賣家實拍外盒，第 1、2、4、5 張為商品示意／規格圖，第 3 張含其他尺寸容器不綁定', '照片：第 6 張為賣家實拍外盒，第 1、2、4、5 張為商品示意／規格圖；原賣場第 3 張照片含其他尺寸容器，不在這次販售內'],
    // What a buyer has to know stays: no photo of the thing itself, a part that is missing, a flaw.
    ['來源3張：第1-2張為原廠外盒（包裝）照，第3張面交地點圖（廣告，不綁定）；賣家未提供商品本體實拍', '照片為原廠外盒（包裝）照；賣家未提供商品本體實拍'],
    ['原頁 4 張皆為本件 Submarine 洗地吸頭不同角度實拍，全部綁定；原頁未見吸塵器主機', '照片皆為本件 Submarine 洗地吸頭不同角度實拍；原賣場未見吸塵器主機'],
    ['來源7張全組已逐張檢視；前3張為同款產品示意圖，沒有本台實拍；後4張為通用品況分級及購買/到貨/保固須知，不綁為商品照', '照片為同款產品示意圖，沒有本台實拍'],
    // A shop's general examples must never read as photos of this copy.
    ['完整6圖皆已目視：1–3為本書封面、斜角及背封實拍；4–5為其他書的通用品況示例、6為通用購買須知，均列AD不綁定，不能當作本書實際缺損或驗貨證據', '照片為本書封面、斜角及背封實拍'],
  ])('%s', (note, plain) => {
    const shown = plainPhotoNote(stored(note));
    expect(shown).toBe(stored(plain));
    expect(plainPhotoNote(shown)).toBe(shown);
  });

  it.each([
    '八至九成新，已過保固，無法綁定悠遊卡', '功能正常，已清潔消毒並解除Apple ID綁定，附充電線一張', '已記名（帳號綁定）；照片為本機實拍', '附綁帶，照片為賣家實拍', '特殊款需綁購，下單前看圖',
  ])('leaves the seller\'s own words alone: %s', words => expect(plainPhotoNote(stored(words))).toBe(stored(words)));

  it('reads only what a tool composed, and changes a public reference without touching the stored text', () => {
    const own = '原頁 5 張，已綁定。照片不綁定', text = stored('第 3 張為紅色別款不綁');
    expect(plainPhotoNote(own)).toBe(own);
    const base = { title: '合成商品', price: 100, currency: 'TWD' }, source = { ...base, kind: 'source' as const, description: text }, listing = { ...base, kind: 'listing' as const, description: text };
    const shown = shownProducts([source, listing] as unknown as Parameters<typeof shownProducts>[0]);
    expect(shown.map(product => product.description)).toEqual([shownSummary(text), text]);
    expect(shown[0].description).toBe(stored('原賣場第 3 張照片是紅色別款，不在這次販售內'));
    expect(source.description).toBe(text);
  });

  it('says the same in the notice under the description, which repeats the note', () => {
    for (const start of ['旋轉拍賣公開商品；庫存未確認，請至原賣場核對。', '露天公開直購商品；庫存未確認，請至原賣場核對。', '蝦皮公開商品；刊登日期未提供，庫存與交易未確認。']) {
      const facts = { priceText: '100', sourceAccessNotice: start + '照片為賣家實拍，第2、10張為金色別款，不綁定。' };
      expect(shownFacts(facts)).toEqual({ priceText: '100', sourceAccessNotice: start + '照片為賣家實拍；原賣場第2、10張照片是金色別款，不在這次販售內。' });
      expect(facts.sourceAccessNotice).toContain('不綁定');
      expect(shownFacts({ sourceAccessNotice: start + '原頁 7 張，已綁定。' })).toEqual({ sourceAccessNotice: start });
      const plain = { sourceAccessNotice: start + '照片為賣家實拍。' };
      expect(shownFacts(plain)).toBe(plain);
    }
    const own = { sourceAccessNotice: '賣家說：照片不綁定。' };
    expect(shownFacts(own)).toBe(own);
  });

  it('files an item under the condition its card shows', () => {
    // 「部分照片…」 sounds like a doubt about the item, but it was only ever about the photos.
    const item = { kind: 'source' as const, title: '合成商品', condition: 'UNKNOWN' as const, description: stored('部分照片為宣傳圖，已不綁', '全新，附原盒') };
    expect(filterCondition(item)).toBe('NEW');
    expect(filterCondition({ ...item, description: plainPhotoNote(item.description) })).toBe('NEW');
    expect(filterCondition({ ...item, description: stored('第 2 張為其他賞別，不綁定', '二手') })).toBe('UNKNOWN');
  });
});
