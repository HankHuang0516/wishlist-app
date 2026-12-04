import test from 'node:test';
import assert from 'node:assert/strict';
import { CREDIT_PAUSE_MS, capacityRefusal, creditShortage, refusalReason, settleUnfinishedJob } from './marketing-outcome.mjs';

// The MiniMax refusal seen on 2026-12-04 (wording shortened); nothing was generated or charged.
const refusal = { index: 0, error_msg: 'image generation needs at least 100 credits, or the equivalent plan allowance, available before it starts. Tell the user to top up credits.' };

function fakes(answers) {
    const posts = [], beats = [], sleeps = [];
    return { posts, beats, sleeps, sleep: async ms => { sleeps.push(ms); },
        post: async (path, body) => { posts.push(path); if (body) posts.push(JSON.stringify(body)); const list = answers[path] ?? []; const status = list.length > 1 ? list.shift() : list[0];
            return status === undefined || status === null ? null : { status }; },
        heartbeat: { paused: async (code, until) => beats.push(['paused', code, until]), failed: async code => beats.push(['failed', code]) } };
}
const settle = (reason, f, now = () => 1000) => settleUnfinishedJob(reason, { post: f.post, heartbeat: f.heartbeat, now, sleep: f.sleep });

test('only a batch refused entirely for credits is a credit shortage', () => {
    assert.equal(creditShortage({ success_items: [], failed_items: [refusal, refusal] }), true);
    assert.equal(creditShortage({ success_items: [{ node_id: 'n1' }], failed_items: [refusal] }), false, 'a partial result keeps its scenes');
    assert.equal(creditShortage({ success_items: [], failed_items: [refusal, { error_msg: 'content policy rejected the prompt' }] }), false);
    assert.equal(creditShortage({ success_items: [], failed_items: [] }), false);
    assert.equal(creditShortage(undefined), false);
});

test('a credit shortage puts the job back in the queue and pauses the worker instead of failing it', async () => {
    const f = fakes({ defer: [204], fail: [204] });
    assert.deepEqual(await settle('GENERATOR_CREDITS_LOW', f), { wait: true, outcome: 'requeued', status: 204 });
    assert.deepEqual(f.posts, ['defer', '{"cause":"ALLOWANCE"}'], 'the job is never failed');
    assert.deepEqual(f.beats, [['paused', 'GENERATOR_CREDITS_LOW', 1000 + CREDIT_PAUSE_MS]]);
});

test('a server error or no answer to the deferral never fails the job; the lease returns it to the queue', async () => {
    const busy = fakes({ defer: [503, 503, 503] });
    assert.deepEqual(await settle('GENERATOR_CREDITS_LOW', busy), { wait: true, outcome: 'left', status: 503 });
    assert.deepEqual(busy.posts.filter(p => p === 'defer'), ['defer', 'defer', 'defer']);
    const silent = fakes({ defer: [null] });
    assert.equal((await settle('GENERATOR_CREDITS_LOW', silent)).outcome, 'left');
    assert.ok(!silent.posts.includes('fail'));
    const recovered = fakes({ defer: [503, 204] });
    assert.equal((await settle('GENERATOR_CREDITS_LOW', recovered)).outcome, 'requeued');
});

test('a lost lease is left alone; a server without the defer route still fails the job', async () => {
    const lost = fakes({ defer: [409] });
    assert.deepEqual(await settle('GENERATOR_CREDITS_LOW', lost), { wait: true, outcome: 'lease-lost', status: 409 });
    assert.deepEqual(lost.posts.filter(p => p === 'defer'), ['defer']);
    const old = fakes({ defer: [404], fail: [204] });
    assert.deepEqual(await settle('GENERATOR_CREDITS_LOW', old), { wait: true, outcome: 'failed', status: 204 });
    assert.deepEqual(old.posts.filter(p => !p.startsWith('{')), ['defer', 'fail']);
});

test('other failures fail the job at once with a fixed code for the monitor', async () => {
    const f = fakes({ fail: [204] });
    assert.deepEqual(await settle('IMAGE_FETCH_FAILED', f), { wait: false, outcome: 'failed', status: 204 });
    assert.deepEqual(f.posts, ['fail']);
    assert.deepEqual(f.beats, [['failed', 'image http IMAGE_FETCH_FAILED']]);
});

test('a rate-limited batch is deferred with its cause; a mixed refusal is not deferred', async () => {
    const limited = { success_items: [], failed_items: [{ error_msg: '429 Too Many Requests' }] };
    assert.equal(capacityRefusal(limited), 'RATE_LIMIT');
    assert.equal(refusalReason(capacityRefusal(limited)), 'GENERATOR_RATE_LIMITED');
    assert.equal(capacityRefusal({ success_items: [], failed_items: [refusal, { error_msg: 'rate limit reached' }] }), 'RATE_LIMIT');
    assert.equal(capacityRefusal({ success_items: [], failed_items: [refusal, { error_msg: 'content policy rejected' }] }), null);
    const f = fakes({ defer: [204] });
    assert.deepEqual(await settle('GENERATOR_RATE_LIMITED', f), { wait: true, outcome: 'requeued', status: 204 });
    assert.deepEqual(f.posts, ['defer', '{"cause":"RATE_LIMIT"}']);
});
