import { getDisplayLocale } from '../utils/localization';

/** Display missing imported prices without altering the original source facts. */
export function sourceLeadPrice(value: string | null | undefined): string {
  const unavailable = () => getDisplayLocale().startsWith('zh') ? '售價待詢問' : 'Ask about price';
  if (!value?.trim()) return unavailable();
  const amount = value.trim().split(/[；;]/, 1)[0].replace(/^原帖標價\s*[：:]\s*/, '').trim();
  if (/^(?:none|null|undefined|nan)(?:\s*元)?$/i.test(amount)) return unavailable();
  return value;
}

/** A source that gives its product away (the same rule as the server's discoveryCatalog.ts sourcePrice + givenAway; a test
 *  checks both agree). Asking about a gift has no limit and uses no inquiry allowance (Hank 2026-11-30). */
export function sourceLeadIsGift(facts: { priceText?: unknown; currencyStatus?: unknown } | null | undefined): boolean {
  const text = typeof facts?.priceText === 'string' ? facts.priceText.trim() : '';
  const part = text.split(/[；;。]/)[0].replace(/^原(?:貼文|帖)(?:標示|標價|價格)\s*[:：]?\s*/, '').trim();
  if (/^(?:免費(?:贈送|贈物|送|索取|自取)?|贈送|贈物|0\s*元\s*(?:免費)?(?:贈送)?)\s*(?:[（(][^）)]*[）)])?$/.test(part)) return true;
  const currency = String(facts?.currencyStatus ?? '');
  const twd = /TWD|NT(?:\$|\b)|台幣|臺幣/i.test(currency) && !/UNKNOWN|未.*(?:確認|核實)|不明/i.test(currency);
  const m = part.match(/^(?:NT\$?|TWD|NTD|\$)?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)\s*(?:元|TWD|NTD)?$/i);
  return twd && !!m && Number(m[1].replace(/,/g, '')) === 0;
}
