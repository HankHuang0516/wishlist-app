import { Prisma, PrismaClient } from '@prisma/client';

// Public, key-free report of actual listing results. Everything here is an
// aggregate: no query in this file selects a title, URL, seller, photo or ID
// into the report, and buildListingReport only copies numbers and timestamps.

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
// Asia/Taipei has no daylight saving, so a whole-hour offset is exact and every
// reporting day starts on a UTC hour boundary (16:00Z).
const TAIPEI_OFFSET_MS = 8 * HOUR_MS;

export const REPORT_TIME_ZONE = 'Asia/Taipei';
export const DEFAULT_REPORT_HOURS = 168;
export const MAX_REPORT_HOURS = 2160;
export const REFRESH_INTERVAL_MS = 120_000;
export const MAX_STALE_MS = 900_000;
// The publicly visible count and the reference prices written per day move slowly, so they are read less often than the rest.
export const VISIBLE_REFRESH_MS = 900_000;

export type HourBucket = { hour: string; firstPublished: number; republished: number; stillPublished: number };
/** How many source references the public can find, and when that was counted. A count that could not be read again keeps its
 *  last value and time and is marked stale; it is null only when this process has never managed to count. */
export type VisibleCount = { count: number | null; asOf: string | null; stale: boolean };
/** Products that got a reference price on each Taipei day a lookup was recorded. Null and stale mean the same as above. */
export type PriceDay = { date: string; pricesWritten: number };
export type PriceDays = { days: PriceDay[] | null; asOf: string | null; stale: boolean };
export type ListingSnapshot = {
  asOf: string;
  buckets: HourBucket[];
  last60Minutes: number;
  coverageStart: string | null;
  latestFirstPublishAt: string | null;
  firstPublishedNotPublishedNow: number;
  records: { total: number; published: number; privatePending: number; withdrawn: number; publishedWithoutPublishEvent: number };
  privatePendingNotUpdatedIn24h: number;
  oldestPrivatePendingUpdateAt: string | null;
  publicSearchEnabled: boolean;
  publiclyVisible: VisibleCount;
  referencePrices: PriceDays;
};

const iso = (ms: number) => new Date(ms).toISOString();
const floorHour = (ms: number) => Math.floor(ms / HOUR_MS) * HOUR_MS;
const taipeiDayStart = (ms: number) => Math.floor((ms + TAIPEI_OFFSET_MS) / DAY_MS) * DAY_MS - TAIPEI_OFFSET_MS;
const taipeiDate = (dayStart: number) => iso(dayStart + TAIPEI_OFFSET_MS).slice(0, 10);
const unavailable = (reason: string) => ({ value: null, state: 'unavailable' as const, reason });

// The event log is the only timestamped record of a publication, and it is
// written in the same transaction as the status change. `createdAt` is a
// timestamp WITHOUT time zone holding UTC, so it is bucketed as-is here and only
// converted to Taipei days from whole UTC hours in buildListingReport.
const SUCCESS_EVENTS = Prisma.sql`
  SELECT e."leadId", e."createdAt",
         row_number() OVER (PARTITION BY e."leadId" ORDER BY e."createdAt", e.id) AS seq
  FROM "SourceLeadRecordEvent" e
  WHERE e.action = 'PUBLISH'
     OR (e.action = 'AUTO_REFERENCE_SAVE' AND e."afterSnapshot" #>> '{result,autoDisplay,state}' = 'DISPLAYED')`;
const utcText = (column: Prisma.Sql) => Prisma.sql`to_char(${column}, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

type ReportDb = Pick<PrismaClient, '$transaction'>;

export async function loadListingSnapshot(db: ReportDb, publicSearchEnabled: boolean, readVisible: () => Promise<VisibleCount>, readPrices: () => Promise<PriceDays>): Promise<ListingSnapshot> {
  const { totals, buckets } = await db.$transaction(async tx => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    const buckets = await tx.$queryRaw<HourBucket[]>(Prisma.sql`
      WITH success AS (${SUCCESS_EVENTS})
      SELECT ${utcText(Prisma.sql`date_trunc('hour', s."createdAt")`)} AS hour,
             (count(*) FILTER (WHERE s.seq = 1))::int AS "firstPublished",
             (count(*) FILTER (WHERE s.seq > 1))::int AS republished,
             (count(*) FILTER (WHERE s.seq = 1 AND l.status = 'PUBLISHED'))::int AS "stillPublished"
      FROM success s JOIN "ExternalSourceLead" l ON l.id = s."leadId"
      GROUP BY date_trunc('hour', s."createdAt")
      ORDER BY date_trunc('hour', s."createdAt")`);
    const rows = await tx.$queryRaw<any[]>(Prisma.sql`
      WITH success AS (${SUCCESS_EVENTS}), clock AS (SELECT now() AT TIME ZONE 'UTC' AS at)
      SELECT ${utcText(Prisma.sql`(SELECT at FROM clock)`)} AS "asOf",
        (SELECT count(*) FROM success s WHERE s.seq = 1 AND s."createdAt" > (SELECT at FROM clock) - interval '1 hour')::int AS "last60Minutes",
        ${utcText(Prisma.sql`(SELECT min(s."createdAt") FROM success s)`)} AS "coverageStart",
        ${utcText(Prisma.sql`(SELECT max(s."createdAt") FROM success s WHERE s.seq = 1)`)} AS "latestFirstPublishAt",
        (SELECT count(*) FROM success s JOIN "ExternalSourceLead" l ON l.id = s."leadId" WHERE s.seq = 1 AND l.status <> 'PUBLISHED')::int AS "firstPublishedNotPublishedNow",
        (SELECT count(*) FROM "ExternalSourceLead")::int AS total,
        (SELECT count(*) FROM "ExternalSourceLead" WHERE status = 'PUBLISHED')::int AS published,
        (SELECT count(*) FROM "ExternalSourceLead" WHERE status = 'PRIVATE_PENDING')::int AS "privatePending",
        (SELECT count(*) FROM "ExternalSourceLead" WHERE status = 'WITHDRAWN')::int AS withdrawn,
        (SELECT count(*) FROM "ExternalSourceLead" l WHERE l.status = 'PUBLISHED' AND NOT EXISTS (SELECT 1 FROM success s WHERE s."leadId" = l.id))::int AS "publishedWithoutPublishEvent",
        (SELECT count(*) FROM "ExternalSourceLead" WHERE status = 'PRIVATE_PENDING' AND "updatedAt" < (SELECT at FROM clock) - interval '24 hours')::int AS "privatePendingNotUpdatedIn24h",
        ${utcText(Prisma.sql`(SELECT min("updatedAt") FROM "ExternalSourceLead" WHERE status = 'PRIVATE_PENDING')`)} AS "oldestPrivatePendingUpdateAt"`);
    return { totals: rows[0], buckets };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, maxWait: 5000, timeout: 15000 });

  const [publiclyVisible, referencePrices] = await Promise.all([
    publicSearchEnabled ? readVisible() : { count: 0, asOf: totals.asOf, stale: false },
    readPrices(),
  ]);
  return { ...toSnapshot(totals, buckets, publicSearchEnabled), publiclyVisible, referencePrices };
}

// Whoever looked the price up, the result is one row here, so this is the only place that has everyone's. It reads this one
// table and never a product: a row keeps its day after the price is withdrawn or expires. `createdAt` holds UTC without a
// time zone, as above. The database stops the query itself, so a slow one cannot outlive the report that asked for it.
export async function loadPriceDays(db: ReportDb): Promise<PriceDay[]> {
  return db.$transaction(async tx => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    await tx.$executeRawUnsafe("SET LOCAL statement_timeout = '8s'");
    return tx.$queryRaw<PriceDay[]>(Prisma.sql`
      SELECT to_char(d.day, 'YYYY-MM-DD') AS date, count(d."writtenKey")::int AS "pricesWritten"
      FROM (SELECT DISTINCT date_trunc('day', o."createdAt" + interval '8 hours') AS day,
                   CASE WHEN o.status = 'VERIFIED' THEN o."productKey" END AS "writtenKey"
            FROM "RetailPriceObservation" o) d
      GROUP BY d.day ORDER BY d.day`);
  }, { maxWait: 5000, timeout: 10_000 });
}

// Counting used to read every published row, evidence included, and apply the eligibility check in this process. Once that no
// longer finished within its 15 seconds, every refresh read the database for 15 seconds and reported nothing.
// `count` now asks the public catalogue read model, which already holds the outcome of that same check for every row.
export function createVisibleCounter(options: { count: (now: Date) => Promise<number | null>; clock?: () => number; refreshMs?: number }) {
  const read = createSlowReader({ name: 'visible count', read: options.count, clock: options.clock, refreshMs: options.refreshMs });
  return async (): Promise<VisibleCount> => { const { value, ...rest } = await read(); return { count: value, ...rest }; };
}

export function createPriceDaysReader(options: { read: () => Promise<PriceDay[]>; clock?: () => number; refreshMs?: number }) {
  const read = createSlowReader({ name: 'price days', ...options });
  return async (): Promise<PriceDays> => { const { value, ...rest } = await read(); return { days: value, ...rest }; };
}

// One read at a time, at most once per refreshMs. `read` answers null (or throws) when it cannot tell; the last value is
// then reported with its own time, and the next report refresh asks again. The event-log counts never depend on this.
function createSlowReader<T>(options: { name: string; read: (now: Date) => Promise<T | null>; clock?: () => number; refreshMs?: number }) {
  const clock = options.clock ?? Date.now;
  const refreshMs = options.refreshMs ?? VISIBLE_REFRESH_MS;
  let last: { value: T; at: number } | null = null;
  let inflight: Promise<void> | null = null;
  const refresh = async () => {
    const at = clock();
    try {
      const value = await options.read(new Date(at));
      if (value !== null) last = { value, at };
    } catch (error) {
      console.error(`[listing-report] ${options.name} failed`, (error as { code?: string })?.code ?? (error as Error)?.name ?? 'UNKNOWN');
    } finally { inflight = null; }
  };
  return async (): Promise<{ value: T | null; asOf: string | null; stale: boolean }> => {
    const due = () => !last || clock() - last.at >= refreshMs;
    if (due()) await (inflight ??= refresh());
    return last ? { value: last.value, asOf: iso(last.at), stale: due() } : { value: null, asOf: null, stale: false };
  };
}

// Every day from the first recorded lookup to the day the count was made; a day in between without a row is a real zero.
function priceDaily({ days, asOf }: PriceDays) {
  if (days === null || asOf === null) return null;
  const written = new Map(days.map(day => [day.date, day.pricesWritten]));
  const today = taipeiDayStart(Date.parse(asOf)), daily = [];
  for (let day = days.length ? Date.parse(days[0].date) - TAIPEI_OFFSET_MS : today; day <= today; day += DAY_MS) {
    const date = taipeiDate(day);
    daily.push({ date, pricesWritten: written.get(date) ?? 0, ...(day === today ? { partial: true } : {}) });
  }
  return daily;
}

function toSnapshot(totals: any, buckets: HourBucket[], publicSearchEnabled: boolean): Omit<ListingSnapshot, 'publiclyVisible' | 'referencePrices'> {
  return {
    asOf: totals.asOf,
    buckets,
    last60Minutes: totals.last60Minutes,
    coverageStart: totals.coverageStart,
    latestFirstPublishAt: totals.latestFirstPublishAt,
    firstPublishedNotPublishedNow: totals.firstPublishedNotPublishedNow,
    records: { total: totals.total, published: totals.published, privatePending: totals.privatePending, withdrawn: totals.withdrawn, publishedWithoutPublishEvent: totals.publishedWithoutPublishEvent },
    privatePendingNotUpdatedIn24h: totals.privatePendingNotUpdatedIn24h,
    oldestPrivatePendingUpdateAt: totals.oldestPrivatePendingUpdateAt,
    publicSearchEnabled,
  };
}

const DEFINITIONS = {
  successfulListing: '一筆紀錄第一次成功公開的那一刻。依據是與狀態變更同一交易寫入的 PUBLISH 事件（或自動展示成功事件），不是候選、擷取或預測。',
  deduplication: '每筆紀錄只算一次，取最早的成功事件。同一 operationId 重試會回放既有結果，不產生新事件，所以不會重算。',
  republishedNotCounted: '重查或改價後再次公開的事件，只列在這個欄位，不算新上架。',
  withdrawals: '已售出或下架不會回頭扣除當時的成功數，歷史數字不會變動；目前已不公開的數量看 firstPublishedNotPublishedNow 與每日的 stillPublishedNow。',
  zeroVersusNull: '涵蓋範圍內的 0 是目前紀錄流程實際沒有上架（事件與狀態同交易寫入，不會漏記）；舊匯入路徑不寫事件，只會出現在 publishedWithoutPublishEvent。null 代表無法確認，例如事件紀錄開始之前。',
  legacyRecords: 'publishedWithoutPublishEvent 是經舊匯入路徑寫入、沒有上架事件的資料，沒有上架時間，不計入成功數，也不代表目前公開可見。',
  publiclyVisible: '買家目前實際搜尋得到的數量，與公開搜尋使用同一套檢查。最多每 15 分鐘重算一次，計算時間看它自己的 asOf，可能與 records.published 差幾筆。state=stale 表示這次沒算出來，回傳的是上一次的數字；從未算出來過才是 null。',
  referencePrices: 'pricesWritten 是當天查到、並寫進網站的新品參考原價件數，不分由誰查的；同一件商品同一天只算一次，隔天以後再查到會再算。查不到或規格不足的不算，網站內建的原廠定價表也不算。之後撤回或過期不會回頭扣除。最多每 15 分鐘重算一次，計算時間看它自己的 asOf；daily 為 null 代表還沒算出來，不是 0。',
  waitingToPublish: '目前存成私人待審的紀錄。時間依最後更新計算，照片重傳或重新儲存都會更新，所以不代表已等待多久。',
  rates: '由已結束的整點小時實際計算，不含進行中的小時；coveredHours 不足時只以涵蓋到的小時為分母。',
  partial: 'partial=true 表示該小時或該日尚未結束，數字還會增加。',
  freshness: 'asOf 是資料庫快照時間。state=stale 表示最近一次重新整理失敗，回傳的是上一份成功結果。secondsSinceLatestFirstPublish 只說明多久沒有新上架，與資料是否新鮮無關。',
};

const PIPELINE_STATE_NOT_ON_SERVER = 'PIPELINE_STATE_NOT_ON_SERVER';
const ATTEMPTS_NOT_RECORDED = 'ATTEMPTS_NOT_RECORDED_ON_SERVER';

export function buildListingReport(snapshot: ListingSnapshot, options: { hours: number; servedAt: number; stale: boolean; targetPerHour: number | null }) {
  const { hours, servedAt, stale, targetPerHour } = options;
  const asOf = Date.parse(snapshot.asOf);
  const currentHour = floorHour(asOf);
  const coverageHour = snapshot.coverageStart === null ? null : floorHour(Date.parse(snapshot.coverageStart));
  const byHour = new Map(snapshot.buckets.map(b => [Date.parse(b.hour), b]));
  const covered = (hour: number) => coverageHour !== null && hour >= coverageHour;

  const sum = (from: number, until: number, pick: (b: HourBucket) => number) => {
    let total = 0;
    for (const [hour, bucket] of byHour) if (hour >= from && hour < until) total += pick(bucket);
    return total;
  };
  const first = (b: HourBucket) => b.firstPublished;

  // Hourly series: hours before the event log began stay null rather than zero.
  const windowStart = currentHour - (hours - 1) * HOUR_MS;
  const points = [];
  for (let hour = windowStart; hour <= currentHour; hour += HOUR_MS) {
    const bucket = byHour.get(hour);
    points.push(covered(hour)
      ? { hourStart: iso(hour), firstPublished: bucket?.firstPublished ?? 0, republishedNotCounted: bucket?.republished ?? 0, covered: true, ...(hour === currentHour ? { partial: true } : {}) }
      : { hourStart: iso(hour), firstPublished: null, republishedNotCounted: null, covered: false });
  }
  const gapEnd = coverageHour === null ? currentHour + HOUR_MS : Math.min(coverageHour, currentHour + HOUR_MS);
  const gaps = windowStart < gapEnd ? [{ from: iso(windowStart), to: iso(gapEnd), reason: 'BEFORE_EVENT_LOG' }] : [];

  // Daily series rolls whole UTC hours up to Taipei days, from the first covered day.
  const todayStart = taipeiDayStart(asOf);
  const dayTotals = new Map<number, { firstPublished: number; republished: number; stillPublished: number }>();
  for (const [hour, bucket] of byHour) {
    const day = taipeiDayStart(hour);
    const totals = dayTotals.get(day) ?? { firstPublished: 0, republished: 0, stillPublished: 0 };
    totals.firstPublished += bucket.firstPublished;
    totals.republished += bucket.republished;
    totals.stillPublished += bucket.stillPublished;
    dayTotals.set(day, totals);
  }
  const daily = [];
  if (coverageHour !== null) {
    for (let day = taipeiDayStart(coverageHour); day <= todayStart; day += DAY_MS) {
      const totals = dayTotals.get(day);
      daily.push({
        date: taipeiDate(day), startsAt: iso(day), endsAt: iso(day + DAY_MS),
        firstPublished: totals?.firstPublished ?? 0,
        republishedNotCounted: totals?.republished ?? 0,
        stillPublishedNow: totals?.stillPublished ?? 0,
        ...(day === todayStart ? { partial: true } : {}),
      });
    }
  }

  const rate = (hoursBack: number) => {
    const from = currentHour - hoursBack * HOUR_MS;
    let coveredHours = 0;
    for (let hour = from; hour < currentHour; hour += HOUR_MS) if (covered(hour)) coveredHours += 1;
    const firstPublished = coveredHours ? sum(from, currentHour, first) : null;
    return { from: iso(from), to: iso(currentHour), coveredHours, firstPublished, perHour: firstPublished === null ? null : Math.round(firstPublished / coveredHours * 100) / 100 };
  };
  const last24 = rate(24);

  // With no events at all the log cannot prove a zero, so every count stays null.
  const count = (value: number) => (coverageHour === null ? null : value);
  const yesterdayStart = todayStart - DAY_MS;
  const firstPublishedTotal = sum(-Infinity, Infinity, first);

  return {
    schemaVersion: 1,
    report: 'wishlist-listing-results',
    timeZone: REPORT_TIME_ZONE,
    utcOffset: '+08:00',
    asOf: snapshot.asOf,
    servedAt: iso(servedAt),
    freshness: {
      state: stale ? 'stale' : 'fresh',
      ageSeconds: Math.max(0, Math.round((servedAt - asOf) / 1000)),
      refreshIntervalSeconds: REFRESH_INTERVAL_MS / 1000,
      maxStaleSeconds: MAX_STALE_MS / 1000,
      latestFirstPublishAt: snapshot.latestFirstPublishAt,
      secondsSinceLatestFirstPublish: snapshot.latestFirstPublishAt === null ? null : Math.max(0, Math.round((asOf - Date.parse(snapshot.latestFirstPublishAt)) / 1000)),
    },
    coverage: {
      from: snapshot.coverageStart,
      to: snapshot.asOf,
      retention: 'NO_PURGE',
      retentionNote: '事件紀錄目前沒有任何清除機制，涵蓋範圍從第一筆事件起到現在。',
    },
    successfulListings: {
      kind: 'actual',
      last60Minutes: { from: iso(asOf - HOUR_MS), to: snapshot.asOf, count: count(snapshot.last60Minutes) },
      currentHour: { hourStart: iso(currentHour), count: count(sum(currentHour, currentHour + HOUR_MS, first)), partial: true },
      today: { date: taipeiDate(todayStart), startsAt: iso(todayStart), to: snapshot.asOf, count: count(sum(todayStart, todayStart + DAY_MS, first)), partial: true },
      yesterday: { date: taipeiDate(yesterdayStart), startsAt: iso(yesterdayStart), endsAt: iso(todayStart), count: coverageHour === null || todayStart <= coverageHour ? null : sum(yesterdayStart, todayStart, first) },
      cumulative: { from: snapshot.coverageStart, to: snapshot.asOf, count: count(firstPublishedTotal) },
      republishedNotCounted: count(sum(-Infinity, Infinity, b => b.republished)),
      firstPublishedNotPublishedNow: count(snapshot.firstPublishedNotPublishedNow),
    },
    daily,
    referencePrices: {
      kind: 'actual',
      asOf: snapshot.referencePrices.asOf,
      daily: priceDaily(snapshot.referencePrices),
      ...(snapshot.referencePrices.days === null ? { state: 'unavailable', reason: 'PRICE_COUNT_INCOMPLETE' } : snapshot.referencePrices.stale ? { state: 'stale' } : {}),
    },
    hourly: { requestedHours: hours, from: iso(windowStart), to: iso(currentHour + HOUR_MS), gaps, points },
    measuredRates: {
      kind: 'measured',
      last24CompleteHours: last24,
      last168CompleteHours: rate(168),
    },
    target: targetPerHour === null
      ? { kind: 'target_not_actual', state: 'unavailable', reason: 'TARGET_NOT_PUBLISHED', perHour: null, gapFromLast24hAverage: null }
      : { kind: 'target_not_actual', state: 'available', perHour: targetPerHour, gapFromLast24hAverage: last24.perHour === null ? null : Math.round((last24.perHour - targetPerHour) * 100) / 100 },
    live: {
      kind: 'live_snapshot',
      asOf: snapshot.asOf,
      publiclyVisible: {
        count: snapshot.publiclyVisible.count, asOf: snapshot.publiclyVisible.asOf, publicSearchEnabled: snapshot.publicSearchEnabled,
        ...(snapshot.publiclyVisible.count === null ? { state: 'unavailable', reason: 'VISIBILITY_CHECK_INCOMPLETE' } : snapshot.publiclyVisible.stale ? { state: 'stale' } : {}),
      },
      records: snapshot.records,
      waitingToPublish: { count: snapshot.records.privatePending, notUpdatedIn24h: snapshot.privatePendingNotUpdatedIn24h, oldestUpdateAt: snapshot.oldestPrivatePendingUpdateAt },
      processing: unavailable(PIPELINE_STATE_NOT_ON_SERVER),
    },
    pipelineOutcomes: {
      failed: unavailable(ATTEMPTS_NOT_RECORDED),
      skipped: unavailable(PIPELINE_STATE_NOT_ON_SERVER),
      failureReasons: unavailable(ATTEMPTS_NOT_RECORDED),
    },
    estimates: null,
    definitions: DEFINITIONS,
  };
}

export class ListingReportUnavailable extends Error {}

type ProviderOptions = {
  load: () => Promise<ListingSnapshot>;
  clock?: () => number;
  refreshMs?: number;
  maxStaleMs?: number;
  retryMs?: number;
  timeoutMs?: number;
};

// One database refresh per interval no matter how much public traffic arrives;
// query parameters only slice this cached snapshot. A failed refresh serves the
// previous result marked stale, and past maxStaleMs it fails rather than show
// old numbers as current or fall back to zero.
export function createListingReportProvider(options: ProviderOptions) {
  const clock = options.clock ?? Date.now;
  const refreshMs = options.refreshMs ?? REFRESH_INTERVAL_MS;
  const maxStaleMs = options.maxStaleMs ?? MAX_STALE_MS;
  const retryMs = options.retryMs ?? 30_000;
  const timeoutMs = options.timeoutMs ?? 25_000;
  let cached: { snapshot: ListingSnapshot; at: number } | null = null;
  let inflight: Promise<boolean> | null = null;
  let lastFailureAt = -Infinity;

  const refresh = () => {
    inflight ??= (async () => {
      let timer: NodeJS.Timeout | undefined;
      try {
        const snapshot = await Promise.race([
          Promise.resolve().then(options.load),
          new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error('LISTING_REPORT_TIMEOUT')), timeoutMs); }),
        ]);
        cached = { snapshot, at: clock() };
        return true;
      } catch (error) {
        lastFailureAt = clock();
        // Database errors can quote the query; log only a code, never the message.
        console.error('[listing-report] refresh failed', (error as { code?: string })?.code ?? (error as Error)?.name ?? 'UNKNOWN');
        return false;
      } finally {
        clearTimeout(timer);
        inflight = null;
      }
    })();
    return inflight;
  };

  return async (): Promise<{ snapshot: ListingSnapshot; stale: boolean }> => {
    const now = clock();
    if (cached && now - cached.at < refreshMs) return { snapshot: cached.snapshot, stale: false };
    const ok = now - lastFailureAt < retryMs ? false : await refresh();
    if (ok && cached) return { snapshot: cached.snapshot, stale: false };
    if (cached && clock() - cached.at < maxStaleMs) return { snapshot: cached.snapshot, stale: true };
    throw new ListingReportUnavailable('LISTING_REPORT_UNAVAILABLE');
  };
}
