import fs from 'node:fs';
import path from 'node:path';
import type { Request, RequestHandler, Response } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { opensPage, sendBusyPage } from '../lib/busyPage';
import { adminKeyAdmission, countAdminKeyUse } from '../lib/adminAdmission';
import { isMinimaxWorker } from '../lib/minimaxWorkerAuth';

const rootFiles = new Set(['index.html', 'web-version.json', 'sw.js', 'registerSW.js', 'manifest.webmanifest', 'pwa-cache-policy.js', 'analytics-frame.html', 'analytics-frame.js', 'robots.txt', 'vite.svg', 'logo.png', 'og-image.png']);
const assetExtension = /\.(?:js|css|png|jpe?g|webp|svg|gif|ico|woff2?|json)$/i;

// Only actual published build files qualify. Uploads, private media, API paths,
// missing files, traversal and non-read methods keep the original request budget.
// Missing/unreadable build directories fail closed; they do not disable limits.
export function publicBuildPaths(buildRoot: string): ReadonlySet<string> {
  const paths = new Set<string>();
  const visit = (directory: string, prefix: string) => {
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(directory, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (!/^[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.test(entry.name)) continue;
      const url = prefix + '/' + entry.name;
      if (entry.isDirectory() && (prefix !== '' || ['assets', 'icons', 'images', 'features'].includes(entry.name))) visit(path.join(directory, entry.name), url);
      else if (entry.isFile() && (prefix ? assetExtension.test(entry.name) : rootFiles.has(entry.name) || /^workbox-[a-zA-Z0-9_-]+\.js$/.test(entry.name))) paths.add(url);
    }
  };
  visit(buildRoot, '');
  if (paths.has('/index.html')) paths.add('/');
  return paths;
}

export function isAccountRead(req: Request): boolean {
  return req.method === 'GET' && /^\/api\/users\/me(?:\/|$)/.test(req.path);
}

function isAccountRequest(req: Request): boolean {
  // The private image controller checks the worker capability AND the live
  // processing lease. Do not mistake that capability for a user-session JWT.
  // All other paths/methods and forged capabilities retain normal user auth.
  if (req.method === 'GET' && /^\/api\/listing-media\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\/image\/?$/i.test(req.path) &&
      isMinimaxWorker(req.headers.authorization)) return false;
  if (isAccountRead(req)) return true;
  const credentials = typeof req.headers.authorization === 'string' || typeof req.headers['x-api-key'] === 'string';
  return credentials && ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
    /^\/api\/(?:users|wishlists|items|native-wishes|chat|listings|listing-media|listing-reports|feedback|source-leads|partner-inquiries|discovery|product-wishes)(?:\/|$)/.test(req.path);
}

// These registered account recovery endpoints already enforce their own
// login/register/security limits. Public browsing must not consume that budget.
function hasDedicatedAuthLimit(req: Request): boolean {
  return req.method === 'POST' && /^\/api\/auth\/(?:login|register|verify-email|reset-password|forgot-password|resend-verification)$/.test(req.path);
}

// Only the existing live-session authenticator can admit this budget. A header
// or claimed user id alone never suffices. Bound authentication attempts by IP
// before doing database work, independently of public browsing saturation.
export function accountReadBudget(authenticate: RequestHandler): RequestHandler {
  const attempt = rateLimit({ windowMs: 15 * 60 * 1000, limit: 1500, standardHeaders: true, legacyHeaders: false,
    message: { errorCode: 'ACCOUNT_AUTH_READ_RATE_LIMIT' } });
  const verified = rateLimit({ windowMs: 15 * 60 * 1000, limit: 500, standardHeaders: true, legacyHeaders: false,
    keyGenerator: req => 'user:' + String((req as Request & { user?: { id: number } }).user!.id),
    message: { errorCode: 'ACCOUNT_READ_RATE_LIMIT' } });
  const writes = rateLimit({ windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false,
    keyGenerator: req => 'user:' + String((req as Request & { user?: { id: number } }).user!.id),
    message: { errorCode: 'ACCOUNT_WRITE_RATE_LIMIT' } });
  return (req, res, next) => {
    if (!isAccountRequest(req)) return next();
    attempt(req, res, error => {
      if (error) return next(error);
      authenticate(req, res, error => {
        if (error) return next(error);
        const id = (req as Request & { user?: { id: number } }).user?.id;
        if (!Number.isSafeInteger(id) || Number(id) <= 0) return res.status(401).json({ errorCode: 'INVALID_TOKEN' });
        const budget = req.method === 'GET' || req.method === 'HEAD' ? verified : writes;
        budget(req, res, error => {
          if (error) return next(error);
          res.locals.verifiedAccountRequest = true;
          next();
        });
      });
    });
  };
}

// Server-held admin credential (x-admin-key) gets its own budget so the source
// pipeline's sequential writes/readbacks do not share the public 500/IP/15min
// bucket with visitors. Only a header that matches ADMIN_API_KEY qualifies; a
// missing, wrong or oversized header falls through to the normal limits, so
// guessing keys never escapes them. The key is never logged or echoed.
export const ADMIN_REQUEST_LIMIT = 6000;
export function adminRequestBudget(getCredential: () => unknown = () => process.env.ADMIN_API_KEY): RequestHandler {
  const budget = rateLimit({ windowMs: 15 * 60 * 1000, limit: ADMIN_REQUEST_LIMIT, standardHeaders: true, legacyHeaders: false,
    keyGenerator: () => 'admin-credential',
    message: { errorCode: 'ADMIN_RATE_LIMIT' } });
  return (req, res, next) => {
    if (!/^\/api\//.test(req.path) || req.headers['x-admin-key'] === undefined) return next();
    let configured: unknown;
    try { configured = getCredential(); } catch { return next(); }
    const { admission, used } = adminKeyAdmission(configured, req.headers['x-admin-key']);
    if (admission !== 'AUTHORIZED' || !used) return next();
    countAdminKeyUse(used, req.path);
    budget(req, res, error => {
      if (error) return next(error);
      res.locals.verifiedAdminRequest = true;
      next();
    });
  };
}

// The local MiniMax/marketing pollers call /api/internal/* every few seconds with
// the server-held worker token. They must not drain the public 500/IP/15min
// bucket shared by visitors and pipeline readbacks from the same address. Only a
// Bearer token that matches WISHLIST_MINIMAX_CALLBACK_TOKEN on these two worker
// mounts qualifies; anything else keeps the normal limits.
export const WORKER_REQUEST_LIMIT = 3000;
export function workerRequestBudget(isWorker: (authorization: string | undefined) => boolean = isMinimaxWorker): RequestHandler {
  const budget = rateLimit({ windowMs: 15 * 60 * 1000, limit: WORKER_REQUEST_LIMIT, standardHeaders: true, legacyHeaders: false,
    keyGenerator: () => 'minimax-worker',
    message: { errorCode: 'WORKER_RATE_LIMIT' } });
  return (req, res, next) => {
    if (!/^\/api\/internal\/(?:marketing|minimax-vision)(?:\/|$)/.test(req.path)) return next();
    if (!isWorker(typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined)) return next();
    budget(req, res, error => {
      if (error) return next(error);
      res.locals.verifiedWorkerRequest = true;
      next();
    });
  };
}

// The pages of the site (client/src/App.tsx): their HTML is one request, whatever else they go on to read. Left out on purpose, so
// that they keep the tighter data budget: a shared wish, whose address is the key to it, and the source managers' pages.
const uuid = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
const sitePage = new RegExp('^/(?:' + ['', 'explore', 'wishes', 'chat', 'social', 'settings(?:/notifications)?', 'login', 'register', 'forgot-password', 'resend-verification',
  'verify-email', 'reset-password', 'change-password', 'terms', 'privacy', 'support', 'account-deletion', 'partners(?:/inquiry)?', 'changelog', 'dashboard', 'source-leads',
  'sell(?:/manual)?', 'my-listings', 'reports', 'purchase-history', 'api-docs', 'api-showcase', 'wishlists(?:/\\d+)?', 'listings(?:/' + uuid + ')?',
  'products/(?:source|external|listing)/' + uuid, 'users/\\d+/(?:wishlists|storefront|profile)'].join('|') + ')/?$', 'i');

/** What one address may read. An address is often many people: a home, an office, a school, everybody on one mobile network's shared
 *  address. Measured with the built site, 2026-12-25 (docs/rate-limits.md): a first visit reads about 150 files, because the service
 *  worker downloads the whole site once, and somebody scrolling fast about 440 photos a minute.
 *  - pages: per minute, so somebody held back waits seconds. Some pages look their product up, so this one stays small.
 *  - files: per 15 minutes, about 40 first visits. Read from disk; the limit is there for the bandwidth.
 *  - thumbnails: per 15 minutes, together with THUMBNAILS_PER_MINUTE (sourceLeadLimits.ts).
 *  - data: everything else, unchanged: every read and write of the API that has no budget of its own. */
export const WEBSITE_LIMITS = { pages: 120, files: 6000, thumbnails: 6000, data: 500 };
// What a page needs on a first visit before anything shows. A page whose files would be refused is an empty white screen.
export const FILES_PER_PAGE = 40;

export function websiteRateLimits(buildRoot: string, given: Partial<typeof WEBSITE_LIMITS> = {}): RequestHandler[] {
  const limits = { ...WEBSITE_LIMITS, ...given };
  const built = publicBuildPaths(buildRoot);
  const isRead = (req: Request) => req.method === 'GET' || req.method === 'HEAD';
  const isPageRead = (req: Request) => isRead(req) && built.has('/index.html') && (sitePage.test(req.path) || req.path === '/index.html');
  const isFileRead = (req: Request) => isRead(req) && built.has(req.path) && !isPageRead(req);
  // Only these public, publication-checked image routes have a separate budget: small pictures, and full-size ones as before.
  const isSourceMediaRead = (variant: string) => { const route = new RegExp('^/api/source-leads/[a-f0-9-]{36}/media/[a-f0-9-]{36}/' + variant + '/?$', 'i'); return (req: Request) => req.method === 'GET' && route.test(req.path); };
  const isThumbnailRead = isSourceMediaRead('thumbnail'), isImageRead = isSourceMediaRead('image');
  const message = { error: '請求過於頻繁，請稍後再試。(Too many requests, please try again later.)', errorCode: 'RATE_LIMIT_EXCEEDED' };
  const secondsTo = (reset: Date | undefined, windowMs: number) => Math.max(1, Math.ceil((reset ? reset.getTime() - Date.now() : windowMs) / 1000));
  const create = (windowMs: number, limit: number, skip: (req: Request, res: Response) => boolean) => rateLimit({
    windowMs, limit, standardHeaders: true, legacyHeaders: false, skip, message,
    // A person who opened a page gets a page. Everything else, the API above all, gets the same JSON as ever.
    handler: (req, res) => { if (opensPage(req)) sendBusyPage(req, res, secondsTo((req as Request & { rateLimit?: { resetTime?: Date } }).rateLimit?.resetTime, windowMs)); else res.status(429).send(message); },
  });
  const quarter = 15 * 60 * 1000;
  const files = create(quarter, limits.files, req => !isFileRead(req));
  const filesForPage: RequestHandler = (req, res, next) => {
    if (!isPageRead(req) || !opensPage(req)) return next();
    Promise.resolve(files.getKey(ipKeyGenerator(req.ip ?? ''))).then(used => {
      // The store still names a window that has ended; the next file read starts a new one.
      if (used?.resetTime && used.resetTime.getTime() > Date.now() && used.totalHits + Math.min(FILES_PER_PAGE, limits.files) > limits.files) return sendBusyPage(req, res, secondsTo(used.resetTime, quarter));
      next();
    }).catch(next);
  };
  // Separate process-local stores, so that no kind of reading uses up another's: downloading a new version cannot exhaust account or
  // chat reads, and saturated data requests cannot stop downloading the recovery/update interface.
  return [
    create(quarter, limits.data, (req, res) => isPageRead(req) || isFileRead(req) || isThumbnailRead(req) || isImageRead(req) || res.locals.verifiedAccountRequest === true || res.locals.verifiedAdminRequest === true || res.locals.verifiedWorkerRequest === true || hasDedicatedAuthLimit(req)),
    create(60 * 1000, limits.pages, req => !isPageRead(req)),
    filesForPage,
    files,
    create(quarter, limits.thumbnails, req => !isThumbnailRead(req)),
    create(quarter, 500, req => !isImageRead(req)),
  ];
}
