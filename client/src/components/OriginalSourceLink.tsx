import { ArrowUpRight } from 'lucide-react';
import { sourceLeadText as text } from '../lib/sourceLeadCopy';
import { sourcePlatform } from '../lib/sourcePlatform';

// A Latin name is set off by spaces from the Chinese characters around it (「到 Facebook 看原文」, 「到蝦皮看原賣場」).
const spaced = (name: string) => /^[\x20-\x7e]+$/.test(name) ? ` ${name} ` : name;

/** `compact` is the button on a card, half a phone wide: it says only what opens, on one line; the card names the platform itself. */
export default function OriginalSourceLink({ url, compact = false }: { url: string; compact?: boolean }) {
  const platform = sourcePlatform(url), shop = platform?.shop;
  const label = compact ? text(shop ? '看原賣場' : '看原文')
    : platform ? text(shop ? '到{site}看原賣場' : '到{site}看原文', { site: spaced(platform.zh), en: platform.en }) : text('到原網站看');
  return <a href={url} target="_blank" rel="noopener noreferrer" className={'group flex min-h-11 min-w-0 items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 text-blue-900 transition hover:bg-blue-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ' + (compact ? 'px-3 py-2 text-sm' : 'px-4 py-3')}>
    <span className={'min-w-0 font-semibold' + (compact ? ' whitespace-nowrap' : '')}>{label}</span>
    <ArrowUpRight className="h-5 w-5 flex-none" aria-hidden="true" />
  </a>;
}
