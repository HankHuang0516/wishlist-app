// The one place that decides whether a scamCaseUrl from the API may be shown
// and opened: only the public scam-records page on eclawbot.com, optionally
// deep-linked to one case. Anything else is a contract error, never a link.
export function validatedScamCaseUrl(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.length > 200) throw new Error('詐騙紀錄連結錯誤');
  let url: URL;
  try { url = new URL(value); } catch { throw new Error('詐騙紀錄連結錯誤'); }
  if (url.protocol !== 'https:' || url.hostname !== 'eclawbot.com' || url.username || url.password || url.port
    || url.search || !/^\/scam-records\/?$/.test(url.pathname)
    || (url.hash !== '' && !/^#case\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(url.hash)))
    throw new Error('詐騙紀錄連結錯誤');
  return url.href;
}
