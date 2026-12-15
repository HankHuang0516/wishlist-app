/** A scam-record case link: only the public scam-records pages on eclawbot.com over https
 *  (the case anchor, e.g. #case/<id>, is part of the link the server sends). */
export function isScamCaseUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'eclawbot.com' && !url.username && !url.password
      && !url.port && !url.search && url.pathname.startsWith('/scam-records/');
  } catch { return false; }
}
