import { ArrowUpRight } from 'lucide-react';
import { sourceLeadText as text } from '../lib/sourceLeadCopy';

// The address names the platform: its Chinese and English name, and whether the link opens a seller's listing or somebody's post.
const platforms: { domains: string[]; site: string; en: string; shop?: true }[] = [
  { domains: ['facebook.com', 'fb.com'], site: ' Facebook ', en: 'Facebook' },
  { domains: ['threads.com', 'threads.net'], site: ' Threads ', en: 'Threads' },
  { domains: ['dcard.tw'], site: ' Dcard ', en: 'Dcard' },
  { domains: ['shopee.tw'], site: '蝦皮', en: 'Shopee', shop: true },
  { domains: ['carousell.com'], site: '旋轉拍賣', en: 'Carousell', shop: true },
  { domains: ['ruten.com.tw'], site: '露天', en: 'Ruten', shop: true },
];

export default function OriginalSourceLink({ url, compact = false }: { url: string; compact?: boolean }) {
  const host = new URL(url).hostname;
  const platform = platforms.find(({ domains }) => domains.some(domain => host === domain || host.endsWith('.' + domain)));
  return <a href={url} target="_blank" rel="noopener noreferrer" className={'group flex min-h-11 min-w-0 items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 text-blue-900 transition hover:bg-blue-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ' + (compact ? 'px-3 py-2 text-sm' : 'px-4 py-3')}>
    <span className="min-w-0 font-semibold">{platform ? text(platform.shop ? '到{site}看原賣場' : '到{site}看原文', { site: platform.site, en: platform.en }) : text('到原網站看')}</span>
    <ArrowUpRight className="h-5 w-5 flex-none" aria-hidden="true" />
  </a>;
}
