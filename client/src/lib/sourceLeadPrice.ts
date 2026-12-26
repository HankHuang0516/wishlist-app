import { getDisplayLocale } from '../utils/localization';
import { publicListingPrice } from './publicListingCopy';
import { sourceLeadIsGift, sourceTwdAmount } from '../../../mobile/shared/sourceGift';

/** A source's price as a buyer reads it, without altering the original source facts: 免費贈送 for a giveaway, NT$ in front of
 *  a bare amount in Taiwan dollars, 售價待詢問 when there is none. A price line that says more than an amount stays as written. */
export function sourceLeadPrice(value: string | null | undefined, currencyStatus?: string): string {
  const unavailable = () => getDisplayLocale().startsWith('zh') ? '售價待詢問' : 'Ask about price';
  if (!value?.trim()) return unavailable();
  const amount = value.trim().split(/[；;]/, 1)[0].replace(/^原帖標價\s*[：:]\s*/, '').trim();
  if (/^(?:none|null|undefined|nan)(?:\s*元)?$/i.test(amount)) return unavailable();
  if (sourceLeadIsGift({ priceText: value, currencyStatus })) return publicListingPrice(0);
  const twd = sourceTwdAmount({ priceText: value, currencyStatus });
  return twd === null ? value : publicListingPrice(twd);
}


// Shared with the App (mobile/shared/sourceGift.ts).
export { sourceLeadIsGift };
