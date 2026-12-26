import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import { labelledAsOurs, OldPhotoFiles } from '../lib/oldPhotoCleanup';
import { ListingFlickrStorage, FlickrMediaUnavailable } from '../lib/listingFlickrStorage';

const keys = ['FLICKR_API_KEY', 'FLICKR_API_SECRET', 'FLICKR_OAUTH_TOKEN', 'FLICKR_OAUTH_TOKEN_SECRET'] as const, prior = keys.map(key => process.env[key]);
beforeAll(() => keys.forEach(key => { process.env[key] = 'synthetic'; }));
afterAll(() => keys.forEach((key, i) => { if (prior[i] === undefined) delete process.env[key]; else process.env[key] = prior[i]; }));

const avatar = { resourceType: 'AVATAR', resourceId: 12 }, wish = { resourceType: 'WISH_IMAGE', resourceId: 12 };
// Flickr splits labels at spaces, so what the old upload sent with commas can come back as one label or as three.
it.each([[avatar, ['wishlist-app,avatar,user-12']], [avatar, ['wishlist-app', 'avatar', 'user-12']], [wish, ['wishlist-app']], [wish, ['wishlist-app,migrated']]])('knows our own photo: %j %j', (photo, labels) =>
    expect(labelledAsOurs(photo, labels)).toBe(true));
it.each([[avatar, []], [avatar, ['timehut']], [avatar, ['wishlist-app']], [avatar, ['wishlist-app,avatar,user-1']], [avatar, ['wishlist-app,avatar,user-123']], [avatar, ['avatar,user-12']],
    [wish, []], [wish, ['eclaw']], [wish, ['migrated']], [wish, ['wishlist-app', 'native-media-1']], [wish, ['wishlist-app,avatar,user-12']], [{ ...wish, resourceType: 'OTHER' }, ['wishlist-app']],
])('leaves another person\'s, another project\'s and a differently used photo alone: %j %j', (photo, labels) => expect(labelledAsOurs(photo, labels)).toBe(false));

it('reads labels, tells a photo that is gone from an answer it cannot trust', async () => {
    const answer = (body: unknown, status = 200) => new ListingFlickrStorage((async () => Response.json(body, { status })) as unknown as typeof fetch).labels('123');
    await expect(answer({ stat: 'ok', photo: { tags: { tag: [{ raw: 'wishlist-app' }, { raw: 'user-12' }] } } })).resolves.toEqual(['wishlist-app', 'user-12']);
    await expect(answer({ stat: 'fail', code: 1, message: 'Photo not found' })).resolves.toBeNull();
    for (const bad of [answer({ stat: 'fail', code: 98 }), answer({ stat: 'fail', code: 1 }, 500), answer({ stat: 'ok' })]) await expect(bad).rejects.toThrow(FlickrMediaUnavailable);
});
it('touches only a file our upload routes wrote', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'old-photo-files-')), files = new OldPhotoFiles(root), ours = 'avatar_1789470000000.jpg';
    try {
        await fs.writeFile(path.join(root, ours), 'x'); await fs.writeFile(path.join(root, 'fallback_tech.png'), 'x');
        for (const name of ['fallback_tech.png', '../1789470000000.png', '/etc/hosts', '', '1789470000000.png/..']) { await expect(files.exists(name)).rejects.toThrow(); await expect(files.remove(name)).rejects.toThrow(); }
        expect(await files.exists(ours)).toBe(true); await files.remove(ours); expect(await files.exists(ours)).toBe(false);
        expect(await fs.readdir(root)).toEqual(['fallback_tech.png']);
    } finally { await fs.rm(root, { recursive: true }); }
});
