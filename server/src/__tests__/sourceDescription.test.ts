import { readFileSync } from 'fs';
import path from 'path';
import { sourceDescription } from '../lib/sourceDescription';
import { productShareMeta } from '../lib/shareMeta';
import type { DiscoveryProduct } from '../lib/discovery';

// The same cases as the website's own test (client/src/lib/sourceDescription.test.ts).
const cases = JSON.parse(readFileSync(path.resolve(__dirname, '../../../shared/source-description-cases.json'), 'utf8')) as { shown: { stored: string; shown: string }[]; unchanged: string[] };

it.each(cases.shown)('leaves out the collector’s own notes: $stored', ({ stored, shown }) => expect(sourceDescription(stored)).toBe(shown));
it.each(cases.unchanged)('keeps the item’s own words: %s', text => expect(sourceDescription(text)).toBe(text));

const product = (kind: DiscoveryProduct['kind'], description: string) => ({ kind, id: '1', title: '合成螢幕', description, price: 900, priceText: '900', currency: 'TWD', thumbnailUrl: null, canonicalUrl: null }) as unknown as DiscoveryProduct;
it('the share preview leaves them out too, and nothing dangles when there was nothing else', () => {
    for (const { stored, shown } of cases.shown) {
        const { description } = productShareMeta(product('source', stored), 'https://wishlist.test');
        expect(description).not.toMatch(/驗貨|按鈕可見|。。| · $/);
        expect(description).toBe('公開來源商品 · NT$ 900 · 庫存待確認' + (shown ? ' · ' + shown.replace(/\s+/g, ' ') : ''));
    }
    // A partner's own text is not the collector's.
    expect(productShareMeta(product('external', '未獨立驗貨，附原盒'), 'https://wishlist.test').description).toContain('未獨立驗貨，附原盒');
});
