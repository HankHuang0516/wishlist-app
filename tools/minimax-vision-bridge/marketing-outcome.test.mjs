import test from 'node:test';
import assert from 'node:assert/strict';
import { CREDIT_PAUSE_MS, creditShortage, settleUnfinishedJob } from './marketing-outcome.mjs';

// The MiniMax refusal seen on 2026-12-04 (wording shortened); nothing was generated or charged.
const refusal = [{ index: 0, error_msg: 'image generation needs at least 100 credits, or the equivalent plan allowance, available before it starts. Tell the user to top up credits.' }];

function fakes(statuses) {
    const posts = [], beats = [];
    return { posts, beats,
        post: async path => { posts.push(path); return statuses[path] === undefined ? null : { status: statuses[path] }; },
        heartbeat: { paused: async (code, until) => beats.push(['paused', code, until]), failed: async code => beats.push(['failed', code]) } };
}

test('a MiniMax credit refusal is recognised; other failures are not', () => {
    assert.equal(creditShortage(refusal), true);
    assert.equal(creditShortage([{ error_msg: 'content policy rejected the prompt' }]), false);
    assert.equal(creditShortage(undefined), false);
});

test('a credit shortage puts the job back in the queue and pauses the worker instead of failing it', async () => {
    const f = fakes({ defer: 204, fail: 204 });
    const result = await settleUnfinishedJob('GENERATOR_CREDITS_LOW', { post: f.post, heartbeat: f.heartbeat, now: () => 1000 });
    assert.deepEqual(f.posts, ['defer'], 'the job is never failed');
    assert.deepEqual(result, { wait: true, requeued: true, status: 204 });
    assert.deepEqual(f.beats, [['paused', 'GENERATOR_CREDITS_LOW', 1000 + CREDIT_PAUSE_MS]]);
});

test('a server without the defer route still fails the job, and the worker still waits for credits', async () => {
    const f = fakes({ defer: 404, fail: 204 });
    const result = await settleUnfinishedJob('GENERATOR_CREDITS_LOW', { post: f.post, heartbeat: f.heartbeat, now: () => 0 });
    assert.deepEqual(f.posts, ['defer', 'fail']);
    assert.deepEqual(result, { wait: true, requeued: false, status: 204 });
});

test('other failures fail the job at once with a fixed code for the monitor', async () => {
    const f = fakes({ fail: 204 });
    const result = await settleUnfinishedJob('IMAGE_FETCH_FAILED', { post: f.post, heartbeat: f.heartbeat });
    assert.deepEqual(f.posts, ['fail']);
    assert.deepEqual(result, { wait: false, requeued: false, status: 204 });
    assert.deepEqual(f.beats, [['failed', 'image http IMAGE_FETCH_FAILED']]);
});
