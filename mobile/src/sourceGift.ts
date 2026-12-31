export * from '../shared/sourceGift';
import { sourceLeadIsGift, sourceTwdAmount } from '../shared/sourceGift';
import { groupedNumber } from '../shared/taiwanFormat';

/** A source's price as the App shows it, the same as the website and the product cards: 免費贈送, NT$ 1,200, or the source's own line. */
export function sourcePriceLabel(facts: { priceText?: string; currencyStatus?: string } | null | undefined): string {
  if (sourceLeadIsGift(facts)) return '免費贈送';
  const twd = sourceTwdAmount(facts);
  return twd === null ? facts?.priceText || '售價待詢問' : 'NT$ ' + groupedNumber(twd, 2);
}
