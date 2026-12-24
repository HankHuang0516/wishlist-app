import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { publicApi } from '../lib/marketplaceApi';
import { getDisplayLocale } from '../utils/localization';

/** Says in one plain line that there are second-hand items to browse, and how many. The number is the live public count: until it
 *  is read, or when it cannot be, the line stands without one; when nothing is public there is no line. */
export default function PublicSourceCount() {
  const [count, setCount] = useState<number | null>(null);
  const locale = getDisplayLocale(), chinese = locale.startsWith('zh');
  useEffect(() => {
    const controller = new AbortController();
    publicApi<unknown>('/source-leads/summary', { signal: controller.signal })
      .then(value => {
        if (controller.signal.aborted) return;
        const result = value as { count?: unknown; enabled?: unknown } | null;
        if (result?.enabled === true && typeof result.count === 'number' && Number.isSafeInteger(result.count) && result.count > 0) setCount(result.count);
        else if (result?.enabled === false || result?.count === 0) setCount(0);
      }).catch(() => { /* The line stays without a number. */ });
    return () => controller.abort();
  }, []);
  if (count === 0) return null;
  const number = count?.toLocaleString(locale);
  return <p className="text-sm text-stone-600" data-public-source-count={count ?? undefined}>
    <Link to="/explore" className="mr-3 inline-flex min-h-11 items-center font-medium text-green-800 underline underline-offset-4">
      {chinese ? number ? `站上有 ${number} 件二手商品可以逛` : '站上有二手商品可以逛' : number ? `Browse ${number} second-hand items` : 'Browse second-hand items'}
    </Link>
    <span className="whitespace-nowrap text-xs">{chinese ? '公開來源資料參考' : 'Reference information from public sources'}</span>
  </p>;
}
