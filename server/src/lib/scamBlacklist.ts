// 疑似詐騙黑名單（看板 #1，Hank 2026-12-15 決定：不撤下，標紅字「疑似詐騙」＋黑名單）。
// 名單不寫死在本 repo（公開 repo 會被搜尋引擎收錄，申訴下架也刪不掉歷史）：
// 改讀 EClaw 反詐紀錄的公開案件列表，案件公開後自動生效、下架後紅字跟著消失。
// 公開列表（GET /scam-records/api/cases）每筆只有主帳號（accountName/accountUrl）；
// 同案其他帳號在案件詳情（GET /scam-records/api/cases/:id）的 posts[].accountName/url，
// 所以刷新時逐案再抓詳情合併。列表上限 100 筆（EClaw visibleCases），超過的案件不會進黑名單。
//
// 快取：TTL 5 分鐘，in-flight 去重。抓取失敗（逾時 2 秒、非 2xx、格式不符）保留舊快取、
// 60 秒後才重試；從未抓成功就用空清單——不擋正常上架與讀取，寧可暫時沒標也不誤擋。
// 同步介面 scamCaseUrlFor 讀快取、過期時背景觸發刷新（DTO 組裝多為同步路徑）；
// 寫入守門與主要讀取入口先 await refreshScamBlacklist() 預熱，確保判定用的是最新名單。
export type ScamBlacklistEntry = { platform: string; account: string; caseUrl: string };

const DEFAULT_API_BASE = 'https://eclawbot.com';
const CASE_PAGE = 'https://eclawbot.com/scam-records/#case/';
const TTL_MS = 5 * 60_000;
const RETRY_MS = 60_000;
const TIMEOUT_MS = 2_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// 從來源貼文網址解析平台與帳號。解析不到回 null（不誤標）。
export function sourceAccount(canonicalUrl: string): { platform: string; account: string } | null {
  let u: URL; try { u = new URL(canonicalUrl); } catch { return null; }
  const host = u.hostname.replace(/^(?:www|m)\./, '').toLowerCase();
  const seg = u.pathname.split('/').filter(Boolean).map(s => decodeURIComponent(s));
  if ((host === 'threads.com' || host === 'threads.net') && seg[0]?.startsWith('@'))
    return { platform: 'Threads', account: seg[0].slice(1).toLowerCase() };
  if (host === 'instagram.com' && seg[0] && !['p', 'reel', 'reels', 'stories', 'explore'].includes(seg[0].toLowerCase()))
    return { platform: 'Instagram', account: seg[0].replace(/^@/, '').toLowerCase() };
  if (host === 'facebook.com' && seg[0] === 'profile.php' && u.searchParams.get('id'))
    return { platform: 'Facebook', account: u.searchParams.get('id')!.toLowerCase() };
  if (host === 'facebook.com' && seg[0] && seg[0] !== 'groups' && seg[0] !== 'profile.php')
    return { platform: 'Facebook', account: seg[0].toLowerCase() };
  if (host === 'dcard.tw' && seg[0] === 'f' && seg[2] === 'p') return null; // Dcard 貼文網址不含帳號
  if (host === 'ruten.com.tw' && seg[0] === 'store' && seg[1])
    return { platform: '露天', account: seg[1].toLowerCase() };
  if (host === 'shopee.tw' && seg[0] && !seg[0].includes('.'))
    return { platform: '蝦皮', account: seg[0].toLowerCase() };
  return null;
}

const normalizeAccount = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const account = value.trim().replace(/^@+/, '').toLowerCase();
  return account && account.length <= 100 && !/[\s/\\?#]/.test(account) ? account : null;
};
const keyOf = (platform: string, account: string) => platform + '\0' + account;

// 測試（jest）預設不連外：除非明確給 SCAM_RECORDS_API_URL（測試以 mock fetch 供應假案件），
// 否則刷新直接跳過、維持空清單，避免其他測試被正式站名單或網路狀態影響。
function apiBase(): string | null {
  const raw = process.env.SCAM_RECORDS_API_URL?.trim();
  if (!raw) return process.env.JEST_WORKER_ID ? null : DEFAULT_API_BASE;
  try {
    const u = new URL(raw);
    if (u.protocol === 'https:' || (u.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(u.hostname)))
      return u.origin + u.pathname.replace(/\/+$/, '');
  } catch { /* 設定不合法就用預設站 */ }
  return DEFAULT_API_BASE;
}

async function fetchJson(url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error('scam-records ' + res.status);
    return await res.json();
  } finally { clearTimeout(timer); }
}

type PublicCase = { id?: unknown; platform?: unknown; accountName?: unknown; accountUrl?: unknown; posts?: unknown };

function addCase(entries: Map<string, string>, card: PublicCase, detail?: PublicCase | null): void {
  if (typeof card.id !== 'string' || !UUID.test(card.id)) return;
  const caseUrl = CASE_PAGE + card.id;
  const platform = typeof card.platform === 'string' ? card.platform : '';
  const add = (plat: string, account: string | null) => {
    if (plat && account && !entries.has(keyOf(plat, account))) entries.set(keyOf(plat, account), caseUrl);
  };
  const addNameAndUrl = (name: unknown, url: unknown) => {
    add(platform, normalizeAccount(name));
    if (typeof url === 'string') {
      const who = sourceAccount(url);
      if (who) add(who.platform, who.account);
    }
  };
  addNameAndUrl(card.accountName, card.accountUrl);
  const posts = Array.isArray(detail?.posts) ? detail.posts : [];
  for (const post of posts) {
    if (post && typeof post === 'object') {
      const p = post as { accountName?: unknown; url?: unknown };
      addNameAndUrl(p.accountName, p.url);
    }
  }
}

async function loadEntries(base: string): Promise<Map<string, string>> {
  const list = await fetchJson(base + '/scam-records/api/cases') as { cases?: unknown };
  if (!list || !Array.isArray(list.cases)) throw new Error('scam-records shape');
  const cards = list.cases.filter((c): c is PublicCase => !!c && typeof c === 'object');
  const entries = new Map<string, string>();
  // 詳情逐案抓（同案其他帳號只在 posts 裡）；單案詳情失敗就只用列表的主帳號，
  // 不讓一筆壞掉擋住整份名單，下一輪 TTL 刷新再補。
  for (let i = 0; i < cards.length; i += 10) {
    await Promise.all(cards.slice(i, i + 10).map(async card => {
      let detail: PublicCase | null = null;
      if (typeof card.id === 'string' && UUID.test(card.id)) {
        try {
          const body = await fetchJson(base + '/scam-records/api/cases/' + card.id) as { case?: unknown };
          if (body?.case && typeof body.case === 'object') detail = body.case as PublicCase;
        } catch { /* 用列表欄位即可 */ }
      }
      addCase(entries, card, detail);
    }));
  }
  return entries;
}

let cache = new Map<string, string>();
let fetchedAt = 0;
let nextAttemptAt = 0;
let inFlight: Promise<void> | null = null;

/** 刷新黑名單快取（過期才真的抓；失敗保留舊快取）。永不 throw。 */
export function refreshScamBlacklist(): Promise<void> {
  const now = Date.now();
  if (fetchedAt && now - fetchedAt < TTL_MS) return Promise.resolve();
  if (inFlight) return inFlight;
  if (now < nextAttemptAt) return Promise.resolve();
  const base = apiBase();
  if (!base) return Promise.resolve();
  inFlight = loadEntries(base)
    .then(entries => { cache = entries; fetchedAt = Date.now(); nextAttemptAt = 0; })
    .catch(() => { nextAttemptAt = Date.now() + RETRY_MS; })
    .finally(() => { inFlight = null; });
  return inFlight;
}

export function scamCaseUrlFor(canonicalUrl: string | null | undefined): string | null {
  if (!canonicalUrl) return null;
  const who = sourceAccount(canonicalUrl); if (!who) return null;
  // 同步讀快取；過期就背景刷新，下一次讀取（或寫入守門的 await）會拿到新名單。
  if (!fetchedAt || Date.now() - fetchedAt >= TTL_MS) void refreshScamBlacklist();
  return cache.get(keyOf(who.platform, who.account)) ?? null;
}

/** 寫入守門用：先等刷新（失敗用舊快取/空清單，不擋正常上架）再判定。 */
export async function scamCaseUrlForAsync(canonicalUrl: string | null | undefined): Promise<string | null> {
  await refreshScamBlacklist();
  return scamCaseUrlFor(canonicalUrl);
}

/** 測試用：清快取，讓 mock fetch 的假案件重新載入。 */
export function resetScamBlacklistCacheForTest(): void {
  cache = new Map(); fetchedAt = 0; nextAttemptAt = 0; inFlight = null;
}
