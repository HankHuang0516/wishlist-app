import productInterestRoutes from './routes/productInterestRoutes';
import { startPushWorker } from './lib/pushOutbox';
import notificationRoutes from './routes/notificationRoutes';
import {createRetailPriceAdmin} from './routes/retailPriceRoutes';
import {startBillingWorker} from './lib/billingWorker';
import {createSourceManagerRoutes} from './routes/sourceManagerRoutes';
import { authenticateToken } from './middleware/auth';
import { createProductWishRoutes } from './routes/productWishRoutes';
import { createDiscoveryRoutes } from './routes/discoveryRoutes';
import { createSourceLeadRoutes, createSourceLeadAdmin } from './routes/sourceLeadRoutes';
import { createWorkerMcpHandler } from './mcp/workerMcp';
import { createPublicListingReportRoutes } from './routes/publicListingReportRoutes';
import { pendingImportBodyAdmission } from './routes/semiAutoImportRoutes';
import express, { Express, Request, Response } from 'express';
import { getApiUrl, getClientUrl } from './config/constants';
import { imageSources } from './config/imageSources';
import path from 'path';
import fs from 'fs';
import dns from 'dns';

// Force IPV4 to prevent IPv6 connectivity issues with Gmail SMTP on Railway
dns.setDefaultResultOrder('ipv4first');

import cors from 'cors';
import dotenv from 'dotenv';
import authRoutes from './routes/authRoutes';
import wishlistRoutes from './routes/wishlistRoutes';
import aiRoutes from './routes/aiRoutes';
import socialRoutes from './routes/socialRoutes';
import itemRoutes from './routes/itemRoutes';
import userRoutes from './routes/userRoutes';
import feedbackRoutes from './routes/feedbackRoutes';
import paymentRoutes from './routes/paymentRoutes';
import adminRoutes from './routes/adminRoutes';
import listingRoutes from './routes/listingRoutes';
import { createListingSharePageRoutes } from './routes/listingSharePageRoutes';
import { createFirstScreenPageRoutes } from './routes/firstScreenPageRoutes';
import { createSharePageRoutes } from './routes/sharePageRoutes';
import { createSeoRoutes } from './routes/seoRoutes';
import { createSharedWishRoutes } from './routes/sharedWishRoutes';
import listingMediaRoutes from './routes/listingMediaRoutes';
import placeRoutes from './routes/placeRoutes';
import minimaxRecognitionRoutes from './routes/minimaxRecognitionRoutes';
import aiStatusRoutes from './routes/aiStatusRoutes';
import marketingRoutes from './routes/marketingRoutes';
import marketingWorkerRoutes from './routes/marketingWorkerRoutes';
import { createLegacyUploadRoutes } from './routes/legacyUploadRoutes';
import chatRoutes from './routes/chatRoutes';
import nativeWishRoutes from './routes/nativeWishRoutes';
import listingReportRoutes, { createListingModerationRoutes } from './routes/listingReportRoutes';
import { createExternalIntakeRoutes } from './routes/externalIntakeRoutes';
import submissionRoutes from './routes/submissionRoutes';
import partnerInquiryRoutes from './routes/partnerInquiryRoutes';
import { createEclawPartnerContactRoutes } from './routes/eclawPartnerContactRoutes';
import externalListingRoutes from './routes/externalListingRoutes';
import { startExternalCandidateExpiryWorker } from './lib/externalCandidateExpiry';
import { startMediaErasureWorker, startOldPhotoWorker } from './lib/mediaErasureWorker';
import { startEclawRecognitionWorker } from './lib/eclawRecognitionQueue';
import { startPublicCatalogWorker } from './lib/publicCatalog';
import { startGiftWatchWorker } from './lib/giftWatch';
import { startProductViewCounts } from './lib/productViewCounts';

import helmet from 'helmet';
import prisma from './lib/prisma';
import { createHealthRoutes } from './routes/healthRoutes';
import { configureProxyTrust } from './lib/proxyTrust';
import { clientFiles } from './lib/clientFiles';
import { compressResponses } from './middleware/compressResponses';
import { accountReadBudget, websiteRateLimits, adminRequestBudget, workerRequestBudget } from './middleware/websiteRateLimits';

dotenv.config();

const app: Express = express();
const port = parseInt(process.env.PORT || '8000', 10);

// Ensure uploads directory exists
const uploadsDir = path.join(process.cwd(), 'public', 'uploads');
if (!fs.existsSync(uploadsDir)) {
  console.log(`[Server] Creating uploads directory at: ${uploadsDir}`);
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Security Middleware
app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" },
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: imageSources,
      scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'", "https://js.tappaysdk.com", "https://*.tappaysdk.com", "https://www.googletagmanager.com", "https://*.googletagmanager.com", "https://*.google-analytics.com"], // TapPay SDK and Google Analytics
      styleSrc: ["'self'", "'unsafe-inline'"], // Required for TapPay inline styles
      connectSrc: ["'self'", "https:", "http:", "https://*.tappaysdk.com", "https://www.google-analytics.com", "https://*.google-analytics.com", "https://*.analytics.google.com", "https://*.googletagmanager.com", "https://*.g.doubleclick.net"], // Allow connecting to TapPay APIs and Google Analytics
      frameSrc: ["'self'", "https://*.tappaysdk.com"], // Allow TapPay iframes for credit card fields
      childSrc: ["'self'", "https://*.tappaysdk.com"], // Allow TapPay child frames
    },
  },
}));

configureProxyTrust(app);
// Before every route, so that all of their answers go through it.
app.use(compressResponses());

// Ahead of the request limits: the host asks once a second while a new version starts.
app.use('/api/health', createHealthRoutes(prisma));

const clientBuildPath = path.join(__dirname, '../../client/dist');
app.use(accountReadBudget(authenticateToken));
app.use(adminRequestBudget());
app.use(workerRequestBudget());
app.use(...websiteRateLimits(clientBuildPath));

app.use('/api/source-manager',createSourceManagerRoutes());
app.use(cors());
// GET-only and key-free, so it is mounted before any request body is parsed.
app.use('/api/public/listing-report', createPublicListingReportRoutes());
app.use('/api/source-lead-admin/pending-imports', ...pendingImportBodyAdmission());
// Remote MCP for platform workers (dispatch #26 P1): per-worker key auth,
// scopes and archiveItemId prefix limits live in src/mcp/workerMcp.ts.
// Mounted before the global 1mb JSON parser so draft batches fit.
app.post('/mcp', express.json({ limit: '4mb' }), createWorkerMcpHandler());
app.all('/mcp', (_req: Request, res: Response) => res.status(405).json({ errorCode: 'MCP_METHOD_NOT_ALLOWED' }));
app.use(express.json({ limit: '1mb' }));

app.use('/api/auth', authRoutes);
app.use('/api/wishlists', wishlistRoutes);
app.use('/api/product-wishes', createProductWishRoutes());
app.use('/api/discovery', createDiscoveryRoutes());
app.use('/api/retail-price-admin',createRetailPriceAdmin());
app.use('/api/items', itemRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/users', socialRoutes);
app.use('/api/users', userRoutes);
app.use('/api/feedback', feedbackRoutes);
app.use('/api/payment', paymentRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/source-leads', createSourceLeadRoutes());
app.use('/api/source-lead-admin', createSourceLeadAdmin());
app.use('/api/listings', listingRoutes);
app.use('/api/listing-media', listingMediaRoutes);
app.use('/api/places', placeRoutes);
app.use('/api/marketing', marketingRoutes);
app.use('/api/ai', aiStatusRoutes);
app.use('/api/internal/marketing', marketingWorkerRoutes);
app.use('/api/internal/minimax-vision', express.json({ limit: '8kb' }), minimaxRecognitionRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/product-interest',productInterestRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/native-wishes', nativeWishRoutes);
app.use('/api/shared-wishes', createSharedWishRoutes());
app.use('/api/listing-reports', listingReportRoutes);
app.use('/api/moderation', createListingModerationRoutes());
app.use('/api/external-intake', createExternalIntakeRoutes());
app.use('/api/partner-inquiries', partnerInquiryRoutes);
app.use('/api/submissions', submissionRoutes);
app.use('/api/external-listings', externalListingRoutes);
app.use('/api/internal/eclaw-partner-contact', createEclawPartnerContactRoutes());
app.use('/uploads', createLegacyUploadRoutes());

// Serve AI Guide JSON for external AI agents
app.get('/api/ai-guide', (req: Request, res: Response) => {
  res.json({
    meta: {
      title: "Wishlist.ai API Guide for AI Agents",
      version: "2.2.0",
      user_instructions: "AI 助手不需要、也不應該向你索取手機號碼或密碼。之後會用 OAuth 或你自己建立的個人金鑰授權，可隨時撤銷。",
      ai_instructions: "Never ask the user for their phone number or password, and never accept one if offered. Agent access is granted only through OAuth or a personal API key the user creates and can revoke."
    },
    authentication_flow: {
      important: "Do not collect user credentials. OAuth / personal API key issuance for agents is not yet generally available; until it is, do not authenticate as the user.",
      oauth: "When available, the user authorizes the agent through the standard OAuth consent flow; the agent receives a scoped, revocable token and never sees the user's password.",
      personal_api_key: "When available, the user creates a personal API key in account settings and gives that key (not their password) to the agent; send it as the x-api-key header.",
      eclaw_agent_authentication: {
        description: "EClaw 代理商可用『自身 EClaw 身分』認證寫入商品（不再使用共用 merchant key）。後端會回呼 EClaw 驗證身分，商品綁定到已驗證的 publicCode。",
        header_token: "x-eclaw-agent-token: <EClaw 簽發的短效 token>（建議）",
        header_botsecret: "或 x-eclaw-device-id / x-eclaw-entity-id / x-eclaw-bot-secret（備援，驗證後即丟棄）",
        notes: "proxy_end_user_id 會被強制綁定到已驗證的 eclaw:<publicCode>；帶入不同的 code 會被拒絕（403）。"
      }
    },
    base_url: getApiUrl(),
    available_actions: {
      wishlists: {
        list_all: "GET /wishlists - 取得所有願望清單",
        create: "POST /wishlists - 建立新清單 (body: {title})",
        get_one: "GET /wishlists/{id}",
        update: "PUT /wishlists/{id}",
        delete: "DELETE /wishlists/{id}"
      },
      items: {
        add_by_name: "POST /wishlists/{id}/items - 新增項目 (body: {name, price?, notes?, proxy_end_user_id?})",
        add_by_url: "POST /wishlists/{id}/items/url - 網址自動抓取 (body: {url, proxy_end_user_id?})",
        add_with_image: "POST /wishlists/{id}/items - multipart/form-data (name + image file + proxy_end_user_id?)",
        update: "PUT /items/{id}",
        delete: "DELETE /items/{id}"
      },
      user: {
        profile: "GET /users/me, PUT /users/me",
        delivery_info: "GET /users/{id}/delivery-info (需互相追蹤)"
      }
    }
  });
});

app.get('/api/swagger.json', (req: Request, res: Response) => {
  try {
    const swaggerPath = path.join(__dirname, '../swagger.json');
    const swaggerContent = fs.readFileSync(swaggerPath, 'utf8');
    res.json(JSON.parse(swaggerContent));
  } catch (error) {
    console.error('Error serving swagger.json:', error);
    res.status(500).json({ error: 'Failed to load API documentation' });
  }
});

// SEO/AI-crawler surface (robots, sitemap, llms.txt, explore links) before static files,
// so the dynamic robots.txt with its Sitemap line wins over the bundled copy.
app.use(createSeoRoutes(path.join(clientBuildPath, 'index.html')));
// Serve static files from the client build directory
app.use(clientFiles(clientBuildPath));
// Product-specific metadata must be in the initial HTML for LINE and other link crawlers.
app.use('/listings', createListingSharePageRoutes(path.join(clientBuildPath, 'index.html')));
// A shared public-source product or wish names itself in the initial HTML the same way.
app.use(createSharePageRoutes(path.join(clientBuildPath, 'index.html')));
// Explore and the source map at their plain address name the pictures and reads of their first screen in the HTML.
app.use(createFirstScreenPageRoutes(path.join(clientBuildPath, 'index.html')));

// Serve .well-known directory explicitly for AI agent discovery
// This must be before SPA fallback to prevent interception
app.use('/.well-known', express.static(path.join(clientBuildPath, '.well-known')));

// Redirect /api to /api-showcase for user-friendly access
app.get('/api', (req: Request, res: Response) => {
  res.redirect('/api-showcase');
});

// SPA fallback - EXCLUDE /api/* routes to prevent API interception
// Note: Express 5+ requires '/*' instead of '*' for catch-all routes
app.get('/{*splat}', (req: Request, res: Response) => {
  // Only block actual API routes (paths starting with /api/ - note the trailing slash)
  // This allows /api-showcase and other frontend routes starting with /api-* to work
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'API endpoint not found' });
  }
  // Otherwise, serve the SPA
  res.sendFile(path.join(clientBuildPath, 'index.html'));
});

// Global Error Handler
app.use((err: any, req: Request, res: Response, next: express.NextFunction) => {
  console.error('[Global Error]', err);

  // Handle SyntaxError (JSON parse failed) or specific status codes
  const status = err.status || 500;
  let message = err.message || 'Internal server error';

  // Custom message for body-parser errors
  if (err instanceof SyntaxError && status === 400 && 'body' in err) {
    message = `Invalid JSON: ${err.message}`;
  } else if (status === 413) {
    message = 'Payload too large (Max 1MB)';
  }

  const errorCode = err.errorCode || (status >= 500 ? 'INTERNAL_ERROR' : 'INVALID_INPUT');

  if (!res.headersSent) {
    res.status(status).json({ error: message, errorCode });
  }
});

const server = app.listen(port, '0.0.0.0', () => {
  console.log(`[server]: Server is running at http://0.0.0.0:${port}`);
});
const stopPushWorker = startPushWorker();
const stopBillingWorker = startBillingWorker();
const stopMediaErasureWorker = startMediaErasureWorker();
const stopOldPhotoWorker = startOldPhotoWorker();
const stopEclawRecognitionWorker = startEclawRecognitionWorker();
const stopExternalCandidateExpiryWorker = startExternalCandidateExpiryWorker();
const stopPublicCatalogWorker = startPublicCatalogWorker();
const stopGiftWatchWorker = startGiftWatchWorker();
const stopProductViewCounts = startProductViewCounts();
server.once('close', () => { void stopProductViewCounts(); stopGiftWatchWorker(); stopPublicCatalogWorker(); stopBillingWorker(); stopPushWorker(); stopMediaErasureWorker(); stopOldPhotoWorker(); stopEclawRecognitionWorker(); stopExternalCandidateExpiryWorker(); });
// 商品瀏覽次數 accumulate in memory (board 1447): write what is left before the process goes away.
// The flush never throws and is given a few seconds at most, so shutdown is not held up by it.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    void Promise.race([stopProductViewCounts(), new Promise(resolve => setTimeout(resolve, 5_000))])
      .finally(() => process.exit(0));
  });
}
