import express from 'express';
import { createLoopbackRequest } from './integration/loopbackHttp';
import prisma from '../lib/prisma';
import { refreshBilling, verifiedPremium, reconcileMarketingCredits, reserveMarketingCredit } from '../lib/billingService';
import { marketingUsedInPeriod } from '../lib/marketingUsage';
import marketingRoutes from '../routes/marketingRoutes';
jest.mock('../middleware/auth', () => ({
  ...jest.requireActual('../middleware/auth'),
  authenticateToken: (req: { user?: { id: number } }, _res: unknown, next: () => void) => { req.user = { id: 71 }; next(); },
}));
jest.mock('../lib/listingCreation', () => ({ ...jest.requireActual('../lib/listingCreation'), listingCreationGate: jest.fn() }));
jest.mock('../lib/billingService', () => ({
  ...jest.requireActual('../lib/billingService'), refreshBilling: jest.fn(), verifiedPremium: jest.fn(),
  reconcileMarketingCredits: jest.fn(), reserveMarketingCredit: jest.fn(),
}));
jest.mock('../lib/billingCatalog', () => ({ ...jest.requireActual('../lib/billingCatalog'), billingPurchasesAvailable: jest.fn(() => false) }));
jest.mock('../lib/marketingAssistantAccess', () => ({ ...jest.requireActual('../lib/marketingAssistantAccess'), marketingEnabledFor: jest.fn(() => true) }));
jest.mock('../lib/marketingUsage', () => ({ marketingUsedInPeriod: jest.fn() }));
jest.mock('../lib/prisma', () => ({ __esModule: true, default: { $transaction: jest.fn() } }));
const app = express();
app.use('/api/marketing', marketingRoutes);
const http = createLoopbackRequest(app);
it('returns synthetic marketing allowance and keeps an unavailable read distinct from zero credits', async () => {
  (prisma.$transaction as jest.Mock).mockImplementation(async (run: (tx: typeof prisma) => Promise<unknown>) => run(prisma));
  jest.mocked(refreshBilling).mockResolvedValueOnce(undefined as never).mockRejectedValueOnce(Error('synthetic unavailable'));
  jest.mocked(verifiedPremium).mockResolvedValueOnce(false);
  jest.mocked(reconcileMarketingCredits).mockResolvedValueOnce({ _sum: { creditRemaining: 4 } } as never);
  jest.mocked(marketingUsedInPeriod).mockResolvedValueOnce(1);
  const ok = await http.get('/api/marketing/availability');
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ available: true, freeMonthlyLimit: 3, freeUsedThisMonth: 1, permanentCreditsRemaining: 4, paidPurchasesAvailable: false });
  expect(marketingUsedInPeriod).toHaveBeenCalledWith(prisma, 71, expect.any(Date));
  expect(reserveMarketingCredit).not.toHaveBeenCalled();
  const unavailable = await http.get('/api/marketing/availability');
  expect(unavailable.status).toBe(503);
  expect(unavailable.body.errorCode).toBe('MARKETING_UNAVAILABLE');
  expect(reconcileMarketingCredits).toHaveBeenCalledTimes(1);
});
