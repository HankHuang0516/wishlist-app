// Can this machine do the test at all? Asked first, so that a machine without a way out is not taken for a broken Wishlist.
//   probe.mjs net|browser <the site's addresses>
const [what, ...addresses] = process.argv.slice(2);
// Says whether it is this machine or only Wishlist that cannot be reached.
const ELSEWHERE = ['https://api.github.com/', 'https://itunes.apple.com/lookup?id=1'];
const reason = error => { let last = error; while (last?.cause) last = last.cause; return String(last?.message ?? last).split('\n')[0].slice(0, 200); };
const tryAll = async (list, use) => { let why; for (const each of list) { try { await use(each); return; } catch (error) { why = reason(error); } } return why; };

async function net() {
  const ask = address => fetch(address, { signal: AbortSignal.timeout(20000), redirect: 'manual' });
  // Any answer will do, also a bad one: judging the site is the test's work.
  const why = await tryAll(addresses.map(address => address + '/api/health'), ask);
  if (!why) return;
  if (/Proxy response \((403|407)\)/.test(why)) return '出網的 proxy 不讓這台連到 Wishlist：' + why;
  if (await tryAll(ELSEWHERE, ask)) return '這台連不上網路：' + why;
}
async function browser() {
  let open;
  try { open = await (await import('./browser.mjs')).openBrowser(); }
  catch (error) { return '瀏覽器開不起來：' + reason(error); }
  try {
    const why = await tryAll(addresses, address => open.page.goto(address + '/', { waitUntil: 'domcontentloaded', timeout: 30000 }));
    if (/ERR_(PROXY|TUNNEL|INTERNET_DISCONNECTED|CERT_AUTHORITY_INVALID|NO_SUPPORTED_PROXIES|SSL_PROTOCOL_ERROR|INVALID_AUTH)/.test(why ?? '')) return '瀏覽器連不出去：' + why;
  } finally { await open.browser.close(); }
}
const why = await (what === 'net' ? net() : browser());
process.stdout.write('RESULT ' + JSON.stringify({ ok: !why, why }) + '\n', () => process.exit(0));
