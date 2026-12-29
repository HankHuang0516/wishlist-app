// The way out to the internet, for the parts that read the published site. A cloud machine may only have one through a
// proxy, with a certificate of its own. None of this is ever given to the isolated server.
import { createHash, X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';

const NAMES = ['HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY'];
const KEEP = [...NAMES, ...NAMES.map(name => name.toLowerCase()), 'NODE_USE_ENV_PROXY', 'NODE_EXTRA_CA_CERTS', 'NODE_USE_SYSTEM_CA', 'SSL_CERT_FILE', 'SSL_CERT_DIR', 'PUPPETEER_CACHE_DIR', 'PUPPETEER_EXECUTABLE_PATH'];

export function outsideEnv(env = process.env) {
  const kept = Object.fromEntries(KEEP.filter(name => env[name]).map(name => [name, env[name]]));
  // Node looks at the proxy settings only when told to.
  if (kept.HTTPS_PROXY || kept.https_proxy || kept.HTTP_PROXY || kept.http_proxy) kept.NODE_USE_ENV_PROXY ??= '1';
  return kept;
}
/** The browser takes the same way: its options, and the name and password some proxies ask for. */
export function browserProxy(env = process.env) {
  const value = env.https_proxy || env.HTTPS_PROXY || env.http_proxy || env.HTTP_PROXY;
  if (!value) return { args: [] };
  const proxy = new URL(value.includes('://') ? value : 'http://' + value), except = env.no_proxy || env.NO_PROXY;
  return {
    args: [`--proxy-server=${proxy.protocol}//${proxy.host}`, ...(except ? ['--proxy-bypass-list=' + except.split(',').map(name => name.trim()).filter(Boolean).join(';')] : [])],
    ...(proxy.username ? { login: { username: decodeURIComponent(proxy.username), password: decodeURIComponent(proxy.password) } } : {}),
  };
}
/** ...and trusts the certificate the machine's proxy signs with, that one only. */
export function browserTrust(env = process.env) {
  if (!env.NODE_EXTRA_CA_CERTS) return [];
  let text; try { text = readFileSync(env.NODE_EXTRA_CA_CERTS, 'utf8'); } catch { return []; }
  const keys = (text.match(/-----BEGIN CERTIFICATE-----[^-]+-----END CERTIFICATE-----/g) ?? [])
    .map(one => createHash('sha256').update(new X509Certificate(one).publicKey.export({ type: 'spki', format: 'der' })).digest('base64'));
  return keys.length ? ['--ignore-certificate-errors-spki-list=' + keys.join(',')] : [];
}
