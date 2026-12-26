// Used by the web (client/src/lib/sourceLeadPrice.ts) and the App.
/** The source's own currency line says Taiwan dollars, and without a doubt. */
export function sourceCurrencyIsTwd(currencyStatus: unknown): boolean {
  const currency = String(currencyStatus ?? '');
  return /TWD|NT(?:\$|\b)|台幣|臺幣/i.test(currency) && !/UNKNOWN|未.*(?:確認|核實)|不明/i.test(currency);
}
/** The number of a price line that is only an amount in Taiwan dollars (「1200」「NT$ 1,200 元」). Null when it says more, or the currency is in doubt. */
export function sourceTwdAmount(facts: { priceText?: unknown; currencyStatus?: unknown } | null | undefined): number | null {
  const bare = String(facts?.priceText ?? '').trim().match(/^(?:NT\$?|\$)?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)\s*元?$/i);
  return bare && sourceCurrencyIsTwd(facts?.currencyStatus) ? Number(bare[1].replace(/,/g, '')) : null;
}
/** A source that gives its product away (the same rule as the server's discoveryCatalog.ts sourcePrice + givenAway; client/src/lib/sourceLeadPrice.test.ts
 *  checks both agree). Asking about a gift has no limit and uses no inquiry allowance (Hank 2026-11-30). */
export function sourceLeadIsGift(facts: { priceText?: unknown; currencyStatus?: unknown } | null | undefined): boolean {
  const text = typeof facts?.priceText === 'string' ? facts.priceText.trim() : '';
  const part = text.split(/[；;。]/)[0].replace(/^原(?:貼文|帖)(?:標示|標價|價格)\s*[:：]?\s*/, '').trim();
  if (/^(?:免費(?:贈送|贈物|送|索取|自取)?|贈送|贈物|0\s*元\s*(?:免費)?(?:贈送)?)\s*(?:[（(][^）)]*[）)])?$/.test(part)) return true;
  const m = part.match(/^(?:NT\$?|TWD|NTD|\$)?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)\s*(?:元|TWD|NTD)?$/i);
  return sourceCurrencyIsTwd(facts?.currencyStatus) && !!m && Number(m[1].replace(/,/g, '')) === 0;
}
