import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

// What LINE and Facebook draw for the site's own addresses (the home page and /explore) comes from this file alone.
const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
const content = (key: string) => html.match(new RegExp(`<meta (?:name|property)="${key}"\\s+content="([^"]*)"`))?.[1];

it('says what the site is for, in the language it is written in', () => {
  expect(html).toContain('<html lang="zh-Hant">');
  for (const key of ['title', 'og:title', 'twitter:title']) expect(content(key)).toBe('Wishlist.ai｜拍照許願，找附近的二手商品');
  for (const key of ['description', 'og:description', 'twitter:description']) expect(content(key)).toMatch(/拍一下.*附近的二手商品/);
  expect(html).not.toMatch(/Momo|PChome|自動識別商品/);
});
it('names a preview picture of the size it states', () => {
  for (const key of ['og:image', 'twitter:image']) expect(content(key)).toBe('https://wishlist-app-production.up.railway.app/og-image.png?v=2');
  const png = readFileSync(resolve(process.cwd(), 'public/og-image.png'));
  expect([png.readUInt32BE(16), png.readUInt32BE(20)].map(String)).toEqual([content('og:image:width'), content('og:image:height')]);
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
});
