import compression from 'compression';
import type { RequestHandler } from 'express';

/**
 * Sends text (pages, scripts, styles, JSON) compressed when the reader accepts it. The proxy in front of this server
 * compresses too, but only after the full size has left here, and outgoing traffic is counted here.
 *
 * Left exactly as they were:
 * - photos, videos and fonts, which are compressed already (`compression.filter` knows them by Content-Type);
 * - event streams, whose messages would wait in the compressor instead of reaching the reader at once;
 * - partial answers, whose Content-Range counts the bytes of the original.
 */
export const compressResponses = (): RequestHandler => compression({
    filter: (req, res) => !res.getHeader('Content-Range')
        && !/^text\/event-stream/i.test(String(res.getHeader('Content-Type') ?? ''))
        && compression.filter(req, res),
});
