// The published website in a real browser at phone size: look, search, open a product, see its picture, go back.
// Read-only and signed out. A step that fails leaves a screenshot.
import { createRequire } from 'node:module';
import path from 'node:path';
import { need, Report } from './app.mjs';

const [address, shots] = process.argv.slice(2), report = new Report();
const puppeteer = createRequire(new URL('../../server/package.json', import.meta.url))('puppeteer');
const browser = await puppeteer.launch({ headless: 'shell', args: ['--no-sandbox', '--disable-dev-shm-usage', '--lang=zh-TW'] });
const page = await browser.newPage(), crashes = [];
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
await page.setExtraHTTPHeaders({ 'Accept-Language': 'zh-TW' });
page.setDefaultTimeout(30000); page.on('pageerror', error => crashes.push(error.message));
const step = (name, work) => report.step(name, async () => {
  crashes.length = 0;
  try { await work(); need(!crashes.length, '網頁程式出錯：' + crashes[0]); }
  catch (error) {
    const file = path.join(shots, `wishlist-${report.rows.length + 1}.png`);
    if (await page.screenshot({ path: file }).catch(() => null)) report.shots = [...report.shots ?? [], file];
    throw error;
  }
});
const card = '[data-testid="discovery-products"] article', title = card + ' .discovery-product-title';
/** At least one picture inside `where` is really drawn, not only present. */
const drawn = where => page.waitForFunction(selector => [...document.querySelectorAll(selector + ' img')].some(image => image.complete && image.naturalWidth >= 80 && image.clientWidth >= 60), {}, where);

await step('首頁打得開，商品圖片有出來', async () => { await page.goto(address + '/', { waitUntil: 'domcontentloaded' }); await drawn('#root'); });
await step('探索有商品和圖片', async () => { await page.goto(address + '/explore', { waitUntil: 'domcontentloaded' }); await page.waitForSelector(title); await drawn(card); });
await step('搜尋「電腦」', async () => {
  const field = await page.waitForSelector('.discovery-search input'); await field.type('電腦');
  const answer = page.waitForResponse(response => new URL(response.url()).pathname === '/api/discovery' && new URL(response.url()).searchParams.get('q') === '電腦');
  await field.press('Enter'); need((await answer).ok(), '搜尋沒有回應'); await new Promise(done => setTimeout(done, 500));
  await page.waitForFunction(selector => document.querySelector('.discovery-grid[aria-busy]') === null && document.querySelectorAll(selector).length > 0, {}, title);
});
let opened;
await step('點商品，看到詳情和圖片', async () => {
  // Low in the list, so that Back has a place to return to. A real tap: it also moves the focus, as a finger does.
  const all = await page.$$(title), item = all[Math.min(5, all.length - 1)]; need(item, '沒有商品可以點');
  opened = await item.evaluate(node => { node.scrollIntoView({ block: 'center' }); return { text: node.innerText, top: scrollY }; });
  await new Promise(done => setTimeout(done, 500)); await item.tap();
  await page.waitForFunction(text => [...document.querySelectorAll('[role="dialog"]')].some(dialog => dialog.innerText.includes(text)), {}, opened.text);
  await drawn('[role="dialog"]');
});
await step('返回：回到搜尋結果的同一個位置', async () => {
  need(opened); await page.goBack();
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
  await page.waitForFunction(top => Math.abs(scrollY - top) < 200, { timeout: 8000 }, opened.top).catch(() => undefined);
  const now = await page.evaluate(selector => ({ url: location.href, top: scrollY, cards: document.querySelectorAll(selector).length }), title);
  need(new URL(now.url).searchParams.get('q') === '電腦' && now.cards, '返回後不在搜尋結果：' + now.url);
  need(Math.abs(now.top - opened.top) < 200, `返回後位置跑掉：${Math.round(opened.top)} → ${Math.round(now.top)}`);
});
await browser.close(); report.finish();
