// 商品瀏覽次數 (board 1447), acceptance 1-5: three opens count three on that Taipei day and the
// next day is its own row; bots, opted-out visitors, our own tools and prefetches do not count;
// concurrent opens total correctly; shutdown writes; a broken write never slows or fails the open
// and the counts survive to the next write; only three columns exist and the log carries no person;
// rows older than 90 days are deleted in small batches and newer ones are kept.
import fs from 'fs';
import path from 'path';
import {
  ProductViewCounter, productViewCutoffDay, shouldCountProductView, taipeiDay,
  type ProductViewEntry,
} from '../lib/productViewCounts';

const KEY = 'source:0e3c5a56-6d2f-4a0b-9d9b-6d6f1c2b7a11';
// 2026-12-31 15:00 in Taipei.
const DAY1 = new Date('2026-12-31T07:00:00Z');
const DAY2 = new Date('2027-01-01T07:00:00Z');

/** An in-memory stand-in for the table, with the same upsert-by-(key, day) meaning. */
function fakeTable() {
  const rows = new Map<string, ProductViewEntry>();
  return {
    rows,
    write: async (entries: ProductViewEntry[]) => {
      for (const e of entries) {
        const at = `${e.day}\n${e.productKey}`, existing = rows.get(at);
        if (existing) existing.views += e.views;
        else rows.set(at, { ...e });
      }
    },
    viewsOn: (day: string, key = KEY) => rows.get(`${day}\n${key}`)?.views ?? 0,
  };
}

describe('product view counts', () => {
  it('counts three opens as three that day, and the next day separately', async () => {
    const table = fakeTable();
    let now = DAY1;
    const counter = new ProductViewCounter({ write: table.write, now: () => now, log: () => {} });
    counter.record(KEY); counter.record(KEY); counter.record(KEY);
    await counter.flush();
    expect(table.viewsOn('2026-12-31')).toBe(3);
    now = DAY2;
    counter.record(KEY);
    await counter.flush();
    expect(table.viewsOn('2026-12-31')).toBe(3);
    expect(table.viewsOn('2027-01-01')).toBe(1);
    expect(table.rows.size).toBe(2);
  });

  it('uses the Taipei day, not UTC', () => {
    // 2026-12-31 23:30 UTC is already 2027-01-01 07:30 in Taipei.
    expect(taipeiDay(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01');
    expect(taipeiDay(new Date('2026-12-31T15:59:00Z'))).toBe('2026-12-31');
    expect(taipeiDay(new Date('2026-12-31T16:00:00Z'))).toBe('2027-01-01');
  });

  it('does not count bots, health checks, tests, our tools, prefetches or opted-out visitors', () => {
    const browser = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1';
    expect(shouldCountProductView({ 'user-agent': browser })).toBe(true);
    for (const agent of [
      'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      'facebookexternalhit/1.1', 'HeadlessChrome/130.0', 'curl/8.0', 'python-requests/2.32',
      'UptimeRobot/2.0', 'kube-probe/1.30 healthcheck', 'node-superagent/3.8.3', '',
    ]) expect(shouldCountProductView({ 'user-agent': agent })).toBe(false);
    expect(shouldCountProductView({})).toBe(false);
    expect(shouldCountProductView({ 'user-agent': browser, dnt: '1' })).toBe(false);
    expect(shouldCountProductView({ 'user-agent': browser, 'sec-gpc': '1' })).toBe(false);
    expect(shouldCountProductView({ 'user-agent': browser, 'x-wishlist-internal': 'recheck' })).toBe(false);
    expect(shouldCountProductView({ 'user-agent': browser, 'sec-purpose': 'prefetch;prerender' })).toBe(false);
  });

  it('totals many concurrent opens correctly', async () => {
    const table = fakeTable();
    const counter = new ProductViewCounter({ write: table.write, now: () => DAY1, log: () => {} });
    await Promise.all(Array.from({ length: 1_000 }, async () => counter.record(KEY)));
    await counter.flush();
    expect(table.viewsOn('2026-12-31')).toBe(1_000);
  });

  it('writes on the timer, at 500 products, and on shutdown', async () => {
    jest.useFakeTimers();
    try {
      const table = fakeTable();
      const counter = new ProductViewCounter({ write: table.write, now: () => DAY1, log: () => {} });
      counter.start();
      counter.record(KEY);
      await jest.advanceTimersByTimeAsync(60_000);
      expect(table.viewsOn('2026-12-31')).toBe(1);
      for (let i = 0; i < 500; i += 1) counter.record(`source:00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
      await jest.advanceTimersByTimeAsync(0);
      expect(counter.pendingProducts).toBe(0);
      counter.record(KEY);
      await counter.stop();
      expect(table.viewsOn('2026-12-31')).toBe(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('a broken write does not slow the open, and the counts survive to the next write', async () => {
    const table = fakeTable();
    const lines: string[] = [];
    let broken = true;
    const counter = new ProductViewCounter({
      write: async entries => {
        if (broken) throw new Error('database is down');
        await table.write(entries);
      },
      now: () => DAY1,
      log: line => lines.push(line),
    });
    // The open itself is memory-only: time it with the write working and with it broken.
    const timeOpens = () => {
      const started = performance.now();
      for (let i = 0; i < 1_000; i += 1) counter.record(KEY);
      return performance.now() - started;
    };
    broken = false;
    const healthyMs = timeOpens();
    await counter.flush();
    broken = true;
    const brokenMs = timeOpens();
    await expect(counter.flush()).resolves.toBeUndefined();
    // eslint-disable-next-line no-console
    console.log(`[product-views] 1000 opens: healthy write ${healthyMs.toFixed(2)}ms, broken write ${brokenMs.toFixed(2)}ms`);
    expect(brokenMs).toBeLessThan(healthyMs + 50);
    expect(counter.pendingProducts).toBe(1);
    broken = false;
    await counter.flush();
    expect(table.viewsOn('2026-12-31')).toBe(2_000);
    // The log carries only the failure count: no product, person or request.
    expect(lines).toEqual(['[product-views] write failed (1)']);
  });

  it('drops the oldest pending product past the memory cap instead of growing', async () => {
    const table = fakeTable();
    const counter = new ProductViewCounter({
      write: table.write, now: () => DAY1, log: () => {}, maxProducts: 3, flushProducts: 100,
    });
    for (const n of [1, 2, 3, 4]) counter.record(`source:00000000-0000-4000-8000-00000000000${n}`);
    expect(counter.pendingProducts).toBe(3);
    await counter.flush();
    expect([...table.rows.values()].map(r => r.productKey).sort()).toEqual([
      'source:00000000-0000-4000-8000-000000000002',
      'source:00000000-0000-4000-8000-000000000003',
      'source:00000000-0000-4000-8000-000000000004',
    ]);
  });

  it('deletes only days older than 90 days, in small batches', async () => {
    const removed: Array<{ beforeDay: string; limit: number }> = [];
    let remaining = 2_500;
    const counter = new ProductViewCounter({
      write: async () => {},
      removeOld: async (beforeDay, limit) => {
        removed.push({ beforeDay, limit });
        const deleted = Math.min(limit, remaining);
        remaining -= deleted;
        return deleted;
      },
      now: () => DAY1,
      log: () => {},
    });
    // 2026-12-31 minus 90 days: 2026-10-02 is exactly 90 days old and is kept; older is deleted.
    expect(productViewCutoffDay(DAY1)).toBe('2026-10-02');
    await counter.cleanup();
    expect(removed).toEqual([
      { beforeDay: '2026-10-02', limit: 1_000 },
      { beforeDay: '2026-10-02', limit: 1_000 },
      { beforeDay: '2026-10-02', limit: 1_000 },
    ]);
  });

  it('the table has only the product key, the day and the count', () => {
    const schema = fs.readFileSync(path.join(__dirname, '../../prisma/schema.prisma'), 'utf8');
    const model = schema.match(/model ProductViewDaily \{([^}]*)\}/)?.[1] ?? '';
    const fields = model.split('\n').map(line => line.trim())
      .filter(line => line && !line.startsWith('//') && !line.startsWith('@@'))
      .map(line => line.split(/\s+/)[0]);
    expect(fields).toEqual(['productKey', 'day', 'views']);
    expect(model).toContain('@@id([productKey, day])');
  });
});
