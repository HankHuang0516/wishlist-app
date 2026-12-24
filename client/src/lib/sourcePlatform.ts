import { getDisplayLocale } from '../utils/localization';

// The address names the platform: its Chinese and English name, and whether the link opens a seller's listing or somebody's post.
export type SourcePlatform = { domains: string[]; zh: string; en: string; shop?: true };
const platforms: SourcePlatform[] = [
  { domains: ['facebook.com', 'fb.com'], zh: 'Facebook', en: 'Facebook' },
  { domains: ['threads.com', 'threads.net'], zh: 'Threads', en: 'Threads' },
  { domains: ['dcard.tw'], zh: 'Dcard', en: 'Dcard' },
  { domains: ['shopee.tw'], zh: '蝦皮', en: 'Shopee', shop: true },
  { domains: ['carousell.com'], zh: '旋轉拍賣', en: 'Carousell', shop: true },
  { domains: ['ruten.com.tw'], zh: '露天', en: 'Ruten', shop: true },
];

/** The platform a public source is on, or undefined for a site that has no name here. */
export function sourcePlatform(url: string | null | undefined): SourcePlatform | undefined {
  let host: string;
  try { host = new URL(url ?? '').hostname; } catch { return undefined; }
  return platforms.find(({ domains }) => domains.some(domain => host === domain || host.endsWith('.' + domain)));
}

/** Where a product is from, in a word or two: a member's own listing, or the site it was found on. */
export function productOrigin(item: { kind: string; canonicalUrl: string | null }): string {
  const chinese = getDisplayLocale().startsWith('zh');
  if (item.kind === 'listing') return chinese ? '會員刊登' : 'Member listing';
  const site = sourcePlatform(item.canonicalUrl);
  return site ? chinese ? site.zh : site.en : chinese ? '其他網站' : 'Another site';
}
