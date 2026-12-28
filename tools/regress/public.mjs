// The published website read by the store App's own checks. Read-only, no account, one request at a time.
import { appModule, need, Report, routeRequests } from './app.mjs';

const [folder, address] = process.argv.slice(2);
// The site allows a limited number of reads per visitor; this stays far below it.
routeRequests(address, address, 3000);
const load = name => appModule(folder, name);
const [api, search, external, discovery, leads, front] = await Promise.all(['api', 'listingSearch', 'externalListingSearch', 'discoveryData', 'sourceLeadData', 'storefrontData'].map(load));
const call = api.createApi(address, () => null), report = new Report(), step = report.step.bind(report), seen = { listing: new Map(), source: new Map(), external: new Map() };
const explore = (name, path, map = false) => step(name, async () => {
  const page = discovery.parseNativeDiscovery(await call(path), address, false, map);
  need(page.items.length, '一件商品都沒有'); for (const item of page.items) seen[item.kind].set(item.id, item);
});
await explore('探索（最新）', '/discovery?source=all&sort=newest&limit=24');
await explore('探索（高 CP）', '/discovery/cp?source=all&sort=cp&limit=24');
await explore('探索（地圖）', '/discovery?source=all&sort=newest&limit=24&presentation=map&bbox=121.4,24.9,121.7,25.2', true);
await explore('贈物專區', '/discovery?source=all&sort=newest&limit=24&main=gifts');
await step('探索（會員刊登）', async () => {
  // Members may have nothing for sale at the moment; the answer must still be readable.
  for (const item of discovery.parseNativeDiscovery(await call('/discovery?source=listing&sort=newest&limit=24'), address, false, false).items) seen.listing.set(item.id, item);
});
await step('外部商品清單', async () => leads.parseLeadPage(await call('/source-leads?presentation=1&approximate=1&q=')));
const some = (map, count) => { const all = [...map.values()]; return all.filter((_, index) => index % Math.max(1, Math.ceil(all.length / count)) === 0); };
await step('外部商品打得開（抽 8 件）', async () => {
  const items = some(seen.source, 8); need(items.length, '沒有外部商品可以測');
  for (const item of items) leads.parseLead(await call('/source-leads/' + item.id + '?presentation=1&photos=2&approximate=1&unlocated=1'));
});
for (const item of some(seen.listing, 3)) await step('會員刊登商品和賣家頁', async () => {
  const answer = await call('/listings/' + item.id); search.parsePublicListing(answer, address, false, true);
  const seller = answer.seller?.id ?? answer.sellerId; if (seller) front.parseStorefront(await call('/users/' + seller + '/storefront'), seller, address);
});
for (const item of some(seen.external, 3)) await step('外部刊登商品', async () => external.parseExternalListing(await call('/external-listings/' + item.id)));
await step('商品圖片讀得到', async () => {
  const item = [...seen.listing.values(), ...seen.source.values()].find(each => each.thumbnailUrl); need(item, '沒有一件商品有圖片');
  const picture = await fetch(item.thumbnailUrl); need(picture.ok && picture.headers.get('content-type')?.startsWith('image/'), '圖片回應 ' + picture.status);
});
report.finish();
