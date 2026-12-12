import express from 'express';
import { createLoopbackRequest } from './integration/loopbackHttp';
import { aiLaneNotice } from '../lib/aiQueueStatus';
import { visionPauseStart, marketingPauseStart } from '../lib/marketingGeneratorPause';
import aiStatusRoutes from '../routes/aiStatusRoutes';

jest.mock('../middleware/auth', () => ({
  ...jest.requireActual('../middleware/auth'),
  authenticateToken: (req: { user?: { id: number } }, _res: unknown, next: () => void) => {
    req.user = { id: 71 };
    next();
  },
}));
jest.mock('../lib/prisma', () => ({ __esModule: true, default: {} }));
jest.mock('../lib/minimaxWorkerAuth', () => ({
  ...jest.requireActual('../lib/minimaxWorkerAuth'),
  minimaxWishUserIds: jest.fn(() => [71]), listingAiEnabledFor: jest.fn(() => false),
}));
jest.mock('../lib/marketingAssistantAccess', () => ({
  ...jest.requireActual('../lib/marketingAssistantAccess'), marketingEnabledFor: jest.fn(() => false),
}));
jest.mock('../lib/marketingGeneratorPause', () => ({
  visionPauseStart: jest.fn(), marketingPauseStart: jest.fn(),
}));
jest.mock('../lib/aiQueueStatus', () => ({ ...jest.requireActual('../lib/aiQueueStatus'), aiLaneNotice: jest.fn() }));

const app = express();
app.use('/api/ai', aiStatusRoutes);
const http = createLoopbackRequest(app);

it('publishes only the enabled lane status and distinguishes a failed status read', async () => {
  const at = new Date('2026-12-12T00:00:00Z');
  const notice = { state: 'PAUSED' as const, since: at.toISOString(), until: null };
  jest.mocked(visionPauseStart).mockResolvedValueOnce({ at, cause: 'ALLOWANCE' }).mockRejectedValueOnce(Error('synthetic outage'));
  jest.mocked(aiLaneNotice).mockReturnValueOnce(notice);
  const ok = await http.get('/api/ai/status');
  expect(ok.status).toBe(200);
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(ok.body).toEqual({ wishPhoto: notice, listingPhoto: null, marketing: null });
  expect(aiLaneNotice).toHaveBeenCalledWith('vision', at, expect.any(Number), 'ALLOWANCE');
  expect(marketingPauseStart).not.toHaveBeenCalled();
  const unavailable = await http.get('/api/ai/status');
  expect(unavailable.status).toBe(503);
  expect(unavailable.body.errorCode).toBe('AI_STATUS_UNAVAILABLE');
});
