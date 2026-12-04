import test from 'node:test';
import assert from 'node:assert/strict';
import { deferVisionJob } from './vision-outcome.mjs';
import { quotaRefusal } from './ai-quota.mjs';

const replies = list => { const calls = []; return { calls, post: async () => { calls.push(1); const s = list.length > 1 ? list.shift() : list[0]; return s === null ? null : { status: s }; } }; };
const noSleep = async () => {};

test('MiniMax allowance and rate-limit refusals are recognised; other errors are not', () => {
    assert.equal(quotaRefusal('image generation needs at least 100 credits, or the equivalent plan allowance'), true);
    assert.equal(quotaRefusal('Your plan allowance has run out'), true);
    assert.equal(quotaRefusal('429 Too Many Requests'), true);
    assert.equal(quotaRefusal('rate limit reached'), true);
    assert.equal(quotaRefusal('content policy rejected the prompt'), false);
    assert.equal(quotaRefusal('maximum tokens exceeded for this prompt'), false);
    assert.equal(quotaRefusal(undefined), false);
});

test('a refused vision job goes back to the queue; no answer never fails it; an old server gets the failure result', async () => {
    assert.equal(await deferVisionJob({ ...replies([204]), sleep: noSleep }), 'requeued');
    const busy = replies([503, 503, 503]);
    assert.equal(await deferVisionJob({ post: busy.post, sleep: noSleep }), 'left');
    assert.equal(busy.calls.length, 3);
    assert.equal(await deferVisionJob({ ...replies([null, 204]), sleep: noSleep }), 'requeued');
    assert.equal(await deferVisionJob({ ...replies([409]), sleep: noSleep }), 'lease-lost');
    assert.equal(await deferVisionJob({ ...replies([404]), sleep: noSleep }), 'old-server');
});
