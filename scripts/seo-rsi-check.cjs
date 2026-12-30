#!/usr/bin/env node
// Daily SEO/RSI measurement for Wishlist (board card 1384).
// Usage: node scripts/seo-rsi-check.cjs [baseUrl] [--sample N]
// Prints one JSON line: {date,total,sitemapProducts,shards,bad,checked,...}
// Exit 1 when bad > 0 so a scheduler/CI can fail loudly.
//
// Cost: reads sitemap index + each shard once (9 shards at ~88k products,
// ~10k URLs each) to count, then fetches only --sample product pages
// (default 30, spread across shards) plus robots/llms/explore. It never
// crawls all 88k pages. Sitemap count vs /api/discovery total is the
// full-population reconciliation; page meta is sampled and says so.
const base = (process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'https://wishlist.eclawbot.com').replace(/\/$/, '');
const sampleArg = process.argv.indexOf('--sample');
const SAMPLE = sampleArg >= 0 ? Number(process.argv[sampleArg + 1]) || 30 : 30;
const UAS = ['GPTBot', 'ClaudeBot', 'PerplexityBot', 'Googlebot', 'Bingbot'];

async function get(path, ua) {
  const r = await fetch(base + path, { headers: ua ? { 'user-agent': ua } : {}, redirect: 'manual' });
  return { status: r.status, type: r.headers.get('content-type') || '', text: await r.text() };
}
const locs = xml => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].replace(/&amp;/g, '&'));

(async () => {
  const bad = [];
  const robots = await get('/robots.txt');
  if (robots.status !== 200 || !robots.text.includes(`Sitemap: ${base}/sitemap.xml`)) bad.push('robots-sitemap-line');
  const llms = await get('/llms.txt');
  if (llms.status !== 200 || !llms.type.includes('text/plain')) bad.push('llms.txt');

  const index = await get('/sitemap.xml');
  if (index.status !== 200 || !index.type.includes('xml')) bad.push('sitemap-index');
  const shardUrls = locs(index.text).filter(u => u.includes('/sitemaps/products-'));
  let sitemapProducts = 0; const sampleUrls = [];
  for (const shard of shardUrls) {
    const page = await get(new URL(shard).pathname);
    if (page.status !== 200 || !page.type.includes('xml')) { bad.push('shard:' + shard); continue; }
    const urls = locs(page.text);
    sitemapProducts += urls.length;
    // Spread the sample: first/middle/last of each shard.
    for (const i of [0, Math.floor(urls.length / 2), urls.length - 1]) if (urls[i]) sampleUrls.push(urls[i]);
  }
  const discovery = await get('/api/discovery');
  let total = null;
  try { total = JSON.parse(discovery.text).total; } catch { bad.push('discovery-total'); }
  if (total !== null && Math.abs(total - sitemapProducts) > Math.max(50, total * 0.01)) {
    bad.push(`count-mismatch total=${total} sitemap=${sitemapProducts}`);
  }

  const checked = sampleUrls.slice(0, SAMPLE);
  for (const url of checked) {
    const page = await get(new URL(url).pathname);
    const ok = page.status === 200 && /<link rel="canonical"/.test(page.text)
      && page.text.includes('"@type":"Product"') && /<h1[^>]*>[^<]+<\/h1>/.test(page.text)
      && /property="og:title"/.test(page.text);
    if (!ok) bad.push('page:' + url);
  }
  if (checked[0]) {
    for (const ua of UAS) {
      const page = await get(new URL(checked[0]).pathname, ua);
      if (page.status !== 200 || !page.text.includes('"@type":"Product"')) bad.push('ua:' + ua);
    }
  }
  const explore = await get('/explore');
  if (!/rel="canonical"[^>]*\/explore/.test(explore.text) || !/href="\/(listings|products)\//.test(explore.text)) bad.push('explore-links');

  console.log(JSON.stringify({
    date: new Date().toISOString().slice(0, 10), base, total, sitemapProducts,
    shards: shardUrls.length, checked: checked.length, bad: bad.length, badItems: bad.slice(0, 20),
  }));
  process.exit(bad.length ? 1 : 0);
})().catch(e => { console.error(JSON.stringify({ bad: 1, error: String(e) })); process.exit(1); });
