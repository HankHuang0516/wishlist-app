// 詐騙黑名單（看板 #1，Hank 2026-12-15 決定：不撤下，標紅字「詐騙」＋黑名單）。
// 平台＋帳號名單，每帳號對應詐騙紀錄表案件網址。增刪走 PR 由管理者審核合併
// （中樞閘道/管理者專用；一般使用者與上架排程無權修改）。之後若需即時增刪，
// 再升級為 DB 表＋admin API，介面 scamCaseUrlFor 不變。
export type ScamBlacklistEntry = { platform: string; account: string; caseUrl: string };
const CASE_A = 'https://eclawbot.com/scam-records/#case/f2ae8119-7119-41fc-8ebc-fddee5f2cbef';
const CASE_B = 'https://eclawbot.com/scam-records/#case/fe969a2d-1e15-4f8d-83ff-070ff2b283c5';
export const SCAM_BLACKLIST: ScamBlacklistEntry[] = [
  { platform: 'Threads', account: 'gggd3863', caseUrl: CASE_A },
  { platform: 'Threads', account: 'lgsjwo', caseUrl: CASE_A },
  { platform: 'Threads', account: 'loco0150', caseUrl: CASE_B },
  { platform: 'Threads', account: 'bikaliao', caseUrl: CASE_B },
  { platform: 'Threads', account: 'zhipeng__1215', caseUrl: CASE_B },
];
// 從來源貼文網址解析平台與帳號。解析不到回 null（不誤標）。
export function sourceAccount(canonicalUrl: string): { platform: string; account: string } | null {
  let u: URL; try { u = new URL(canonicalUrl); } catch { return null; }
  const host = u.hostname.replace(/^www\./, '').toLowerCase();
  const seg = u.pathname.split('/').filter(Boolean).map(s => decodeURIComponent(s));
  if ((host === 'threads.com' || host === 'threads.net') && seg[0]?.startsWith('@'))
    return { platform: 'Threads', account: seg[0].slice(1).toLowerCase() };
  if (host === 'facebook.com' && seg[0] && seg[0] !== 'groups' && seg[0] !== 'profile.php')
    return { platform: 'Facebook', account: seg[0].toLowerCase() };
  if (host === 'dcard.tw' && seg[0] === 'f' && seg[2] === 'p') return null; // Dcard 貼文網址不含帳號
  if (host === 'ruten.com.tw' && seg[0] === 'store' && seg[1])
    return { platform: '露天', account: seg[1].toLowerCase() };
  if (host === 'shopee.tw' && seg[0] && !seg[0].includes('.'))
    return { platform: '蝦皮', account: seg[0].toLowerCase() };
  return null;
}
export function scamCaseUrlFor(canonicalUrl: string | null | undefined): string | null {
  if (!canonicalUrl) return null;
  const who = sourceAccount(canonicalUrl); if (!who) return null;
  return SCAM_BLACKLIST.find(e => e.platform === who.platform && e.account.toLowerCase() === who.account)?.caseUrl ?? null;
}
