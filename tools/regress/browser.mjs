// The browser both the check before the start and the walk through the website use.
import { createRequire } from 'node:module';
import { browserProxy } from './outside.mjs';

export async function openBrowser() {
  const puppeteer = createRequire(new URL('../../server/package.json', import.meta.url))('puppeteer'), { args, login } = browserProxy();
  const browser = await puppeteer.launch({ headless: 'shell', args: ['--no-sandbox', '--disable-dev-shm-usage', '--lang=zh-TW', ...args] });
  const page = await browser.newPage(); if (login) await page.authenticate(login);
  return { browser, page };
}
