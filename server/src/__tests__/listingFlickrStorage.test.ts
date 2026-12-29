import sharp from 'sharp';
import { randomUUID } from 'crypto';
import { ListingFlickrStorage, FlickrMediaUnavailable, clearMediaCache, mediaCacheStats, validatedFlickrSource } from '../lib/listingFlickrStorage';

const prior = { key: process.env.FLICKR_API_KEY, secret: process.env.FLICKR_API_SECRET,
    token: process.env.FLICKR_OAUTH_TOKEN, tokenSecret: process.env.FLICKR_OAUTH_TOKEN_SECRET };
beforeEach(() => {
    clearMediaCache();
    process.env.FLICKR_API_KEY = 'synthetic'; process.env.FLICKR_API_SECRET = 'synthetic';
    process.env.FLICKR_OAUTH_TOKEN = 'synthetic'; process.env.FLICKR_OAUTH_TOKEN_SECRET = 'synthetic';
});
afterAll(() => {
    for (const [key, value] of [['FLICKR_API_KEY', prior.key], ['FLICKR_API_SECRET', prior.secret],
        ['FLICKR_OAUTH_TOKEN', prior.token], ['FLICKR_OAUTH_TOKEN_SECRET', prior.tokenSecret]] as const) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
});

const jpeg = () => sharp({ create: { width: 32, height: 32, channels: 3, background: '#ffffff' } }).webp().toBuffer();
const sizes = { stat: 'ok', sizes: { size: [
    { label: 'Large 1600', source: 'https://live.staticflickr.com/22/123456_abc_h.jpg' },
    { label: 'Small 320', source: 'https://live.staticflickr.com/22/123456_abc_n.jpg' },
] } };

describe('native Flickr media adapter', () => {
    it('uploads a sanitized private master and records only Flickr-owned renditions', async () => {
        const fetcher = jest.fn().mockImplementation(async (_url: string, init: RequestInit) => {
            if (init.body instanceof FormData) {
                expect(init.body.get('is_public')).toBe('0'); expect(init.body.get('hidden')).toBe('2');
                expect(init.body.get('photo')).toBeInstanceOf(Blob);
                return new Response('<rsp stat="ok"><photoid>123456</photoid></rsp>');
            }
            return Response.json(sizes);
        });
        const stored = await new ListingFlickrStorage(fetcher as typeof fetch).upload(randomUUID(), await jpeg());
        expect(stored).toEqual({ photoId: '123456', imageSource: sizes.sizes.size[0].source,
            thumbnailSource: sizes.sizes.size[1].source });
        expect(fetcher).toHaveBeenCalledTimes(2);
    });
    it('says in the log when Flickr never answered an upload, and still refuses the photo', async () => {
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        try {
            const timeout = Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
            await expect(new ListingFlickrStorage(jest.fn().mockRejectedValue(timeout) as typeof fetch).upload(randomUUID(), await jpeg())).rejects.toBe(timeout);
            expect(warn.mock.calls.map(call => call.join(' '))).toEqual([expect.stringMatching(/^Flickr upload did not finish: TimeoutError after \d+ ms, sending the photo$/)]);
        } finally { warn.mockRestore(); }
    });
    it('rejects mismatched or attacker-controlled CDN sources', () => {
        expect(() => validatedFlickrSource('https://live.staticflickr.com.evil.test/1/123_abc_n.jpg', '123')).toThrow(FlickrMediaUnavailable);
        expect(() => validatedFlickrSource('https://live.staticflickr.com/1/999_abc_n.jpg', '123')).toThrow(FlickrMediaUnavailable);
        expect(() => validatedFlickrSource('https://live.staticflickr.com/1/123_abc_n.jpg?redirect=1', '123')).toThrow(FlickrMediaUnavailable);
    });
    it('fails closed without complete credentials', async () => {
        delete process.env.FLICKR_OAUTH_TOKEN;
        await expect(new ListingFlickrStorage().ready()).rejects.toThrow(FlickrMediaUnavailable);
    });
    it('refuses an upload-only Flickr token before any photo is sent', async () => {
        const fetcher = jest.fn().mockResolvedValue(Response.json({ stat: 'ok', oauth: { perms: { _content: 'write' } } }));
        await expect(new ListingFlickrStorage(fetcher as typeof fetch).ready()).rejects.toThrow(FlickrMediaUnavailable);
        expect(fetcher).toHaveBeenCalledTimes(1);
    });
    it('deletes a remote upload if Flickr returns an invalid CDN URL', async () => {
        const fetcher = jest.fn().mockImplementation(async (_url: string, init: RequestInit) => init.body instanceof FormData
            ? new Response('<rsp stat="ok"><photoid>123456</photoid></rsp>')
            : init.method === 'POST' ? Response.json({ stat: 'ok' })
                : Response.json({ stat: 'ok', sizes: { size: [{ label: 'Small 320', source: 'https://attacker.invalid/secret.jpg' }] } }));
        await expect(new ListingFlickrStorage(fetcher as typeof fetch).upload(randomUUID(), await jpeg())).rejects.toThrow(FlickrMediaUnavailable);
        expect(fetcher).toHaveBeenCalledTimes(3);
    });
    // What Flickr lists for a photo depends on the photo's own size: nothing larger than it (within a small tolerance).
    const flickr = (listed: Array<[string, string, number | string, number | string, string?]>) => jest.fn().mockImplementation(async (_url: string, init: RequestInit) =>
        init.body instanceof FormData ? new Response('<rsp stat="ok"><photoid>123456</photoid></rsp>')
            : init.method === 'POST' ? Response.json({ stat: 'ok' })
                : Response.json({ stat: 'ok', sizes: { size: listed.map(([label, suffix, width, height, query = '']) =>
                    ({ label, width, height, source: `https://live.staticflickr.com/22/123456_abc${suffix}.jpg${query}` })) } }));
    const at = (suffix: string) => `https://live.staticflickr.com/22/123456_abc${suffix}.jpg`;
    // How Flickr links the original of a private photo: signed, and good for about an hour.
    const expiring = '?s=eyJpIjoxMjM0NTYsImUiOjE3OTcxNjE3NTksInMiOiJzeW50aGV0aWMiLCJ2IjoxfQ';
    const sent = async (fetcher: jest.Mock) => {
        const photo = (fetcher.mock.calls.find(([, init]) => init.body instanceof FormData)?.[1].body as FormData).get('photo') as Blob;
        const { width, height } = await sharp(Buffer.from(await photo.arrayBuffer())).metadata();
        return [width, height];
    };
    it('enlarges a photo under 320px on its long side before upload, and sends a larger one as it is', async () => {
        const photo = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#ffffff' } }).jpeg().toBuffer();
        const tiny = flickr([['Small 320', '_n', 320, 192]]);
        await new ListingFlickrStorage(tiny as typeof fetch).upload(randomUUID(), await photo(264, 158));
        const [width, height] = await sent(tiny);
        expect(width).toBe(320); expect(Math.abs(Number(height) - 320 * 158 / 264)).toBeLessThanOrEqual(1);
        const tall = flickr([['Small 320', '_n', 120, 320]]);
        await new ListingFlickrStorage(tall as typeof fetch).upload(randomUUID(), await photo(30, 80));
        expect(await sent(tall)).toEqual([120, 320]);
        const usual = flickr([['Small 320', '_n', 320, 240], ['Small 400', '_w', 400, 300]]);
        await new ListingFlickrStorage(usual as typeof fetch).upload(randomUUID(), await photo(400, 300));
        expect(await sent(usual)).toEqual([400, 300]);
    });
    it('never keeps an original whose link expires, as Flickr gives a private photo, and takes a lasting rendition', async () => {
        // What Flickr listed for a 264x158 photo uploaded as it was, which used to be refused with 503.
        const fetcher = flickr([['Square', '_s', 75, 75], ['Large Square', '_q', 150, 150], ['Thumbnail', '_t', 100, 60],
            ['Small', '_m', 240, 144], ['Original', '_o', 264, 158, expiring]]);
        expect(await new ListingFlickrStorage(fetcher as typeof fetch).upload(randomUUID(), await jpeg()))
            .toEqual({ photoId: '123456', imageSource: at('_m'), thumbnailSource: at('_m') });
        expect(fetcher).toHaveBeenCalledTimes(2);
        const warned = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        try {
            const onlyExpiring = flickr([['Square', '_s', 75, 75], ['Original', '_o', 90, 60, expiring]]);
            await expect(new ListingFlickrStorage(onlyExpiring as typeof fetch).upload(randomUUID(), await jpeg())).rejects.toThrow(FlickrMediaUnavailable);
            expect(onlyExpiring).toHaveBeenCalledTimes(3);
            expect(warned).toHaveBeenCalledTimes(1);
        } finally { warned.mockRestore(); }
    });
    it('logs the code and message Flickr refuses an upload with, and has nothing to remove', async () => {
        const warned = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        try {
            const fetcher = jest.fn().mockResolvedValue(new Response('<rsp stat="fail"><err code="5" msg="Filetype was not recognised" /></rsp>'));
            await expect(new ListingFlickrStorage(fetcher as typeof fetch).upload(randomUUID(), await jpeg())).rejects.toThrow(FlickrMediaUnavailable);
            expect(fetcher).toHaveBeenCalledTimes(1);
            expect(warned).toHaveBeenCalledWith('Flickr refused the upload:', 200, '5 Filetype was not recognised');
            const down = jest.fn().mockResolvedValue(new Response('<html>busy</html>', { status: 502 }));
            await expect(new ListingFlickrStorage(down as typeof fetch).upload(randomUUID(), await jpeg())).rejects.toThrow(FlickrMediaUnavailable);
            expect(warned).toHaveBeenLastCalledWith('Flickr refused the upload:', 502, 'no photo id');
        } finally { warned.mockRestore(); }
    });
    it('keeps a photo smaller than every usual rendition, using the largest uncropped one Flickr lists', async () => {
        // A 179x277 source photo: no "Small 320", which is the least the image used to need.
        const fetcher = flickr([['Square', '_s', 75, 75], ['Large Square', '_q', 150, 150], ['Thumbnail', '_t', 65, 100],
            ['Small', '_m', 155, 240], ['Original', '_o', 179, 277]]);
        const stored = await new ListingFlickrStorage(fetcher as typeof fetch).upload(randomUUID(), await jpeg());
        expect(stored).toEqual({ photoId: '123456', imageSource: at('_o'), thumbnailSource: at('_m') });
        expect(fetcher).toHaveBeenCalledTimes(2);
    });
    it('never stands a cropped square in for a tiny photo, and reads sizes Flickr sends as text', async () => {
        const fetcher = flickr([['Square', '_s', '75', '75'], ['Large Square', '_q', '150', '150'], ['Original', '_o', '90', '60']]);
        const stored = await new ListingFlickrStorage(fetcher as typeof fetch).upload(randomUUID(), await jpeg());
        expect(stored).toEqual({ photoId: '123456', imageSource: at('_o'), thumbnailSource: at('_o') });
    });
    it('takes the 500px and 400px renditions by the names Flickr gives them', async () => {
        const listed: Array<[string, string, number, number]> = [['Square', '_s', 75, 75], ['Thumbnail', '_t', 100, 75], ['Small', '_m', 240, 180],
            ['Small 320', '_n', 320, 240], ['Small 400', '_w', 400, 300]];
        expect(await new ListingFlickrStorage(flickr([...listed, ['Original', '_o', 430, 322]]) as typeof fetch).upload(randomUUID(), await jpeg()))
            .toMatchObject({ imageSource: at('_w'), thumbnailSource: at('_n') });
        expect(await new ListingFlickrStorage(flickr([...listed, ['Medium', '', 500, 375], ['Original', '_o', 520, 390]]) as typeof fetch).upload(randomUUID(), await jpeg()))
            .toMatchObject({ imageSource: at(''), thumbnailSource: at('_n') });
    });
    it('still refuses a large photo whose renditions Flickr has not listed, and removes the upload', async () => {
        const warned = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        try {
            const large = flickr([['Square', '_s', 75, 75], ['Large Square', '_q', 150, 150], ['Original', '_o', 4000, 3000]]);
            await expect(new ListingFlickrStorage(large as typeof fetch).upload(randomUUID(), await jpeg())).rejects.toThrow(FlickrMediaUnavailable);
            expect(large).toHaveBeenCalledTimes(3);
            // An image that fits but a thumbnail that does not: both are needed.
            const noThumbnail = flickr([['Square', '_s', 75, 75], ['Original', '_o', 1000, 750]]);
            await expect(new ListingFlickrStorage(noThumbnail as typeof fetch).upload(randomUUID(), await jpeg())).rejects.toThrow(FlickrMediaUnavailable);
            // No sizes to judge by: nothing but a wanted name will do.
            const unsized = jest.fn().mockImplementation(async (_url: string, init: RequestInit) => init.body instanceof FormData
                ? new Response('<rsp stat="ok"><photoid>123456</photoid></rsp>')
                : init.method === 'POST' ? Response.json({ stat: 'ok' })
                    : Response.json({ stat: 'ok', sizes: { size: [{ label: 'Original', source: at('_o') }] } }));
            await expect(new ListingFlickrStorage(unsized as typeof fetch).upload(randomUUID(), await jpeg())).rejects.toThrow(FlickrMediaUnavailable);
            expect(warned).toHaveBeenCalledTimes(3);
            expect(String(warned.mock.calls[0][1])).toBe('Square 75x75, Large Square 150x150, Original 4000x3000');
            expect(warned.mock.calls.flat().join(' ')).not.toMatch(/staticflickr|123456/);
        } finally { warned.mockRestore(); }
    });
    it('reads a rendition from Flickr once and answers later and concurrent readers from memory', async () => {
        const bytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(2000, 7)]);
        const fetcher = jest.fn().mockImplementation(async () => new Response(bytes, { headers: { 'content-type': 'image/jpeg', 'content-length': String(bytes.length) } }));
        const storage = new ListingFlickrStorage(fetcher as typeof fetch), url = 'https://live.staticflickr.com/22/123456_abc_n.jpg';
        expect(storage.cached(url, '123456')).toBe(false);
        const [first, second] = await Promise.all([storage.read(url, '123456'), storage.read(url, '123456')]);
        expect(first.equals(bytes)).toBe(true); expect(second).toBe(first);
        expect(await new ListingFlickrStorage(fetcher as typeof fetch).read(url, '123456')).toBe(first);
        expect(fetcher).toHaveBeenCalledTimes(1);
        expect(storage.cached(url, '123456')).toBe(true);
        expect(mediaCacheStats()).toMatchObject({ small: { entries: 1, bytes: bytes.length }, large: { entries: 0 }, inFlight: 0 });
        await new ListingFlickrStorage(fetcher as typeof fetch).read('https://live.staticflickr.com/22/123456_abc_h.jpg', '123456');
        expect(fetcher).toHaveBeenCalledTimes(2);
    });
    it('does not remember a failed or invalid read, and keeps a large rendition apart from thumbnails', async () => {
        const url = 'https://live.staticflickr.com/22/123456_abc_n.jpg';
        const failing = jest.fn().mockResolvedValue(new Response('nope', { status: 503 }));
        await expect(new ListingFlickrStorage(failing as typeof fetch).read(url, '123456')).rejects.toThrow(FlickrMediaUnavailable);
        const html = jest.fn().mockResolvedValue(new Response('<html>', { headers: { 'content-type': 'text/html' } }));
        await expect(new ListingFlickrStorage(html as typeof fetch).read(url, '123456')).rejects.toThrow(FlickrMediaUnavailable);
        expect(mediaCacheStats()).toMatchObject({ small: { entries: 0 }, inFlight: 0 });
        const large = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(200 * 1024, 1)]);
        const fetcher = jest.fn().mockResolvedValue(new Response(large, { headers: { 'content-type': 'image/jpeg' } }));
        await new ListingFlickrStorage(fetcher as typeof fetch).read('https://live.staticflickr.com/22/123456_abc_h.jpg', '123456');
        expect(mediaCacheStats()).toMatchObject({ small: { entries: 0 }, large: { entries: 1, bytes: large.length } });
    });
});
