// The browser both the check before the start and the walk through the website use.
import { createRequire } from 'node:module';
import { browserProxy, browserTrust } from './outside.mjs';
import { relay } from './relay.mjs';

export async function openBrowser(env = process.env) {
  const puppeteer = createRequire(new URL('../../server/package.json', import.meta.url))('puppeteer');
  // Name and password go along from the first request: some proxies refuse a browser that waits to be asked for them.
  const way = await relay(env), { args } = browserProxy(way ? { ...env, https_proxy: way.address } : env);
  try {
    const browser = await puppeteer.launch({ headless: 'shell', args: ['--no-sandbox', '--disable-dev-shm-usage', '--lang=zh-TW', ...args, ...browserTrust(env)] });
    browser.once('disconnected', () => way?.close());
    return { browser, page: await browser.newPage() };
  } catch (error) { way?.close(); throw error; }
}
