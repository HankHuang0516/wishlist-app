import { Response, Router } from 'express';
import rateLimit from 'express-rate-limit';
import { AuthRequest, authenticateToken } from '../middleware/auth';
import { placeAt, searchPlaces } from '../lib/placeLookup';

// POST bodies keep typed addresses and points out of URLs and HTTP logs.
const router = Router();
const lookups = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false,
    message: { error: '地址查詢太頻繁，一分鐘後會恢復', errorCode: 'PLACE_RATE_LIMIT' } });
const unavailable = (res: Response) => res.status(503).json({ error: '地址查詢暫時連不上，仍可在地圖上拖曳大頭針選位', errorCode: 'PLACE_LOOKUP_UNAVAILABLE' });

router.post('/search', authenticateToken, lookups, async (req: AuthRequest, res: Response) => {
    res.set('Cache-Control', 'private, no-store');
    const query = req.body?.query;
    if (!req.body || Object.keys(req.body).join(',') !== 'query' || typeof query !== 'string' || query.trim().length < 2 || query.length > 120)
        return res.status(400).json({ error: '請輸入地址或地標', errorCode: 'PLACE_QUERY_INVALID' });
    try { return res.json({ results: await searchPlaces(query.trim()) }); }
    catch { return unavailable(res); }
});

router.post('/reverse', authenticateToken, lookups, async (req: AuthRequest, res: Response) => {
    res.set('Cache-Control', 'private, no-store');
    const { latitude, longitude } = req.body ?? {};
    if (!req.body || Object.keys(req.body).sort().join(',') !== 'latitude,longitude' || typeof latitude !== 'number' || typeof longitude !== 'number' ||
        latitude < 20 || latitude > 26.6 || longitude < 117 || longitude > 123.8)
        return res.status(400).json({ error: '請選擇台灣範圍內的位置', errorCode: 'PLACE_POINT_INVALID' });
    try { return res.json(await placeAt(latitude, longitude)); }
    catch { return unavailable(res); }
});

export default router;
