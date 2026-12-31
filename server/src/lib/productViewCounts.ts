// 商品瀏覽次數 (board 1447): how often each public product's detail was opened, per Taipei day, for
// internal ordering only (source recheck looks at the most-viewed first). Nothing about who viewed is
// kept: the table holds only the product key, the day and the count, and the request's account, IP,
// device, browser string and referrer are never stored or logged. The browser string is read once to
// tell bots apart and then discarded.
//
// Opens accumulate in memory and are written in batches: every 60 seconds, once 500 products are
// pending, and once more on shutdown. A failed write never reaches the page that was opened; the
// counts stay for the next write, and past the memory cap the oldest pending product is dropped.
import { Prisma } from '@prisma/client';
import prisma from './prisma';

export type ProductViewEntry = { productKey: string; day: string; views: number };
type WriteChunk = (entries: ProductViewEntry[]) => Promise<void>;
type DeleteOld = (beforeDay: string, limit: number) => Promise<number>;

export const PRODUCT_VIEW_FLUSH_MS = 60_000;
export const PRODUCT_VIEW_FLUSH_PRODUCTS = 500;
export const PRODUCT_VIEW_MAX_PRODUCTS = 5_000;
export const PRODUCT_VIEW_KEEP_DAYS = 90;
const WRITE_CHUNK = 500, DELETE_BATCH = 1_000, DELETE_BATCHES = 10;

const taipei = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' });

/** The Taipei calendar day of a moment, as YYYY-MM-DD. */
export function taipeiDay(now: Date): string {
  const parts = Object.fromEntries(taipei.formatToParts(now).map(p => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function addDays(day: string, days: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Days strictly before this are older than the retention window and may be deleted. */
export function productViewCutoffDay(now: Date): string {
  return addDays(taipeiDay(now), -PRODUCT_VIEW_KEEP_DAYS);
}

// Search engines and other bots, health/uptime probes, automated tests and scripted clients. A real
// browser or the store app never sends these words; the string is only matched, never kept.
const BOT = /bot|crawler|spider|slurp|bingpreview|facebookexternalhit|headless|puppeteer|playwright|lighthouse|pagespeed|uptime|healthcheck|health-check|pingdom|statuscake|monitor|curl\/|wget|python-requests|python-urllib|axios\/|node-fetch|go-http-client|java\/|superagent|postmanruntime|insomnia/i;

/**
 * Whether this request is a person opening the product. Bots, health checks, tests and our own tools
 * (which send x-wishlist-internal) do not count, and neither does a visitor who turned usage
 * statistics off (the web client checks analyticsPrivacy.ts before sending; DNT/GPC headers are the
 * same signal arriving here). Prefetches are not opens either.
 */
export function shouldCountProductView(headers: Record<string, string | string[] | undefined>): boolean {
  const get = (name: string) => {
    const value = headers[name];
    return (Array.isArray(value) ? value[0] : value) ?? '';
  };
  if (get('dnt') === '1' || get('sec-gpc') === '1') return false;
  if (get('x-wishlist-internal')) return false;
  if (/prefetch/i.test(get('sec-purpose') + ' ' + get('purpose'))) return false;
  const agent = get('user-agent');
  return agent !== '' && !BOT.test(agent);
}

async function writeChunk(entries: ProductViewEntry[]): Promise<void> {
  const values = Prisma.join(entries.map(e => Prisma.sql`(${e.productKey}, ${e.day}, ${e.views})`));
  await prisma.$executeRaw`
    INSERT INTO "ProductViewDaily" ("productKey", "day", "views") VALUES ${values}
    ON CONFLICT ("productKey", "day") DO UPDATE SET "views" = "ProductViewDaily"."views" + EXCLUDED."views"`;
}

async function deleteOld(beforeDay: string, limit: number): Promise<number> {
  return prisma.$executeRaw`
    DELETE FROM "ProductViewDaily" WHERE ctid IN (
      SELECT ctid FROM "ProductViewDaily" WHERE "day" < ${beforeDay} LIMIT ${limit})`;
}

export class ProductViewCounter {
  private pending = new Map<string, ProductViewEntry>();
  private timer: NodeJS.Timeout | null = null;
  private flushing: Promise<void> | null = null;
  private flushAgain = false;
  private lastCleanupDay = '';
  failures = 0;

  constructor(private options: {
    write?: WriteChunk;
    removeOld?: DeleteOld;
    now?: () => Date;
    flushMs?: number;
    flushProducts?: number;
    maxProducts?: number;
    log?: (line: string) => void;
  } = {}) {}

  private now() { return this.options.now?.() ?? new Date(); }
  private logFailure() {
    this.failures += 1;
    // Only the failure count is logged: never a product, a person or a request.
    (this.options.log ?? console.error)(`[product-views] write failed (${this.failures})`);
  }

  get pendingProducts() { return this.pending.size; }

  /** One open. Memory only: the caller never waits for the database. */
  record(productKey: string): void {
    const day = taipeiDay(this.now()), mapKey = `${day}\n${productKey}`, existing = this.pending.get(mapKey);
    if (existing) existing.views += 1;
    else {
      const max = this.options.maxProducts ?? PRODUCT_VIEW_MAX_PRODUCTS;
      while (this.pending.size >= max) {
        const oldest = this.pending.keys().next().value;
        if (oldest === undefined) break;
        this.pending.delete(oldest);
      }
      this.pending.set(mapKey, { productKey, day, views: 1 });
    }
    if (this.pending.size >= (this.options.flushProducts ?? PRODUCT_VIEW_FLUSH_PRODUCTS)) void this.flush();
  }

  /** Write everything pending. Never throws; what could not be written stays for the next flush. */
  flush(): Promise<void> {
    if (this.flushing) { this.flushAgain = true; return this.flushing; }
    if (!this.pending.size) return Promise.resolve();
    const entries = [...this.pending.values()];
    this.pending.clear();
    const write = this.options.write ?? writeChunk;
    this.flushing = (async () => {
      for (let at = 0; at < entries.length; at += WRITE_CHUNK) {
        try {
          await write(entries.slice(at, at + WRITE_CHUNK));
        } catch {
          this.logFailure();
          this.restore(entries.slice(at));
          break;
        }
      }
    })().finally(() => {
      this.flushing = null;
      if (this.flushAgain) { this.flushAgain = false; void this.flush(); }
    });
    return this.flushing;
  }

  private restore(entries: ProductViewEntry[]): void {
    const max = this.options.maxProducts ?? PRODUCT_VIEW_MAX_PRODUCTS;
    // The failed counts are the oldest, so they go back in front; anything past the cap drops the oldest.
    const merged = new Map<string, ProductViewEntry>();
    for (const entry of [...entries, ...this.pending.values()]) {
      const mapKey = `${entry.day}\n${entry.productKey}`, existing = merged.get(mapKey);
      if (existing) existing.views += entry.views;
      else merged.set(mapKey, { ...entry });
    }
    while (merged.size > max) merged.delete(merged.keys().next().value as string);
    this.pending = merged;
  }

  /** Delete days past the retention window, a small batch at a time. Never throws. */
  async cleanup(): Promise<void> {
    const beforeDay = productViewCutoffDay(this.now()), remove = this.options.removeOld ?? deleteOld;
    try {
      for (let batch = 0; batch < DELETE_BATCHES; batch += 1) {
        if (await remove(beforeDay, DELETE_BATCH) < DELETE_BATCH) return;
      }
    } catch {
      this.logFailure();
    }
  }

  start(): void {
    if (this.timer) return;
    const tick = () => {
      void this.flush();
      const today = taipeiDay(this.now());
      if (this.lastCleanupDay !== today) { this.lastCleanupDay = today; void this.cleanup(); }
    };
    tick();
    this.timer = setInterval(tick, this.options.flushMs ?? PRODUCT_VIEW_FLUSH_MS);
    this.timer.unref?.();
  }

  /** Shutdown: stop the timer and write what is left. */
  async stop(): Promise<void> {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    await this.flush();
  }
}

/** The one counter the routes record into. */
export const productViews = new ProductViewCounter();

export function startProductViewCounts(): () => Promise<void> {
  productViews.start();
  return () => productViews.stop();
}
