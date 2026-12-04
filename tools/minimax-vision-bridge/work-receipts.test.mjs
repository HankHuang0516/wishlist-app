import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { workReceipts, workerHeartbeat } from './work-receipts.mjs';

const lines = dir => readdirSync(dir).filter(name => name.endsWith('.jsonl'))
    .flatMap(name => readFileSync(join(dir, name), 'utf8').trim().split('\n').map(line => JSON.parse(line)));

test('a receipt holds only a one-way key, the metric and a time', async () => {
    const root = mkdtempSync(join(tmpdir(), 'receipts-')), jobId = '12345678-1234-1234-1234-123456789012';
    const receipts = workReceipts('worker', 'metric', { root });
    await receipts.start();
    await receipts.completed(jobId);
    const [entry] = lines(join(root, 'worker'));
    assert.deepEqual(Object.keys(entry), ['v', 'key', 'metric', 'at']);
    assert.match(entry.key, /^[0-9a-f]{64}$/);
    assert.ok(!JSON.stringify(entry).includes(jobId));
    assert.equal(statSync(join(root, 'worker')).mode & 0o777, 0o700);
});

test('a failed write never throws, withholds the heartbeat, then recovers', async () => {
    const root = mkdtempSync(join(tmpdir(), 'receipts-')), dir = join(root, 'worker');
    const receipts = workReceipts('worker', 'metric', { root });
    await receipts.start();
    const before = statSync(join(dir, 'alive')).mtimeMs;
    const blocker = join(dir, `${new Date().toISOString().slice(0, 10)}.jsonl`);
    mkdirSync(blocker);
    await new Promise(resolve => setTimeout(resolve, 20));
    await receipts.completed('first');
    assert.equal(statSync(join(dir, 'alive')).mtimeMs, before);
    rmdirSync(blocker);
    await receipts.completed('second');
    assert.equal(lines(dir).length, 2);
    assert.ok(statSync(join(dir, 'alive')).mtimeMs > before);
});

test('concurrent completions each land exactly once', async () => {
    const root = mkdtempSync(join(tmpdir(), 'receipts-')), dir = join(root, 'worker');
    const receipts = workReceipts('worker', 'metric', { root });
    await Promise.all(['a', 'b', 'c', 'd'].map(job => receipts.completed(job)));
    assert.equal(lines(dir).length, 4);
    assert.equal(new Set(lines(dir).map(entry => entry.key)).size, 4);
});

// 2026-12-04: the monitor reads this file; a failure with no later success must be visible there.
test('the heartbeat records polls, results and fixed error codes for the monitor', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'heartbeat-')), file = join(dir, 'heartbeat.json');
    let t = Date.parse('2026-12-04T10:07:00Z');
    const beat = workerHeartbeat(file, { now: () => t, minGapMs: 15000 });
    await beat.polled(204);
    let hb = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(hb.lastPollStatus, 200, 'no job is still a successful poll');
    assert.equal(hb.lastPollAt, '2026-12-04T10:07:00.000Z');
    t += 3000; await beat.failed('image http IMAGE_FETCH_FAILED');
    hb = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(hb.lastError, 'image http IMAGE_FETCH_FAILED');
    assert.equal(hb.lastErrorAt, '2026-12-04T10:07:03.000Z');
    assert.equal(hb.lastItemAt, null, 'a failure with no later result');
    t += 60000; await beat.succeeded();
    hb = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(hb.lastItemAt, '2026-12-04T10:08:03.000Z');
    await beat.polled(503);
    hb = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(hb.lastPollStatus, 503); assert.equal(hb.lastError, 'pending HTTP 503');
    assert.equal(statSync(file).mode & 0o777, 0o600);
    await beat.failed('https://secret.example/?token=abc');
    assert.ok(!readFileSync(file, 'utf8').includes('?'), 'only safe characters are kept');
});

test('a credit pause tells the monitor MiniMax quota ran out and when the worker asks again; a result clears it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'heartbeat-')), file = join(dir, 'heartbeat.json');
    let t = Date.parse('2026-12-04T11:28:43Z');
    const beat = workerHeartbeat(file, { now: () => t });
    await beat.paused('GENERATOR_CREDITS_LOW', t + 300000);
    let hb = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(hb.quotaProblem, true);
    assert.equal(hb.quotaSince, '2026-12-04T11:28:43.000Z');
    assert.equal(hb.nextAttemptAt, '2026-12-04T11:33:43.000Z');
    assert.equal(hb.lastError, 'GENERATOR_CREDITS_LOW');
    t += 300000; await beat.paused('GENERATOR_CREDITS_LOW', t + 300000);
    hb = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(hb.quotaSince, '2026-12-04T11:28:43.000Z', 'the pause keeps its first start');
    assert.equal(hb.nextAttemptAt, '2026-12-04T11:38:43.000Z');
    t += 60000; await beat.succeeded();
    hb = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(hb.quotaProblem, false); assert.equal(hb.quotaSince, null); assert.equal(hb.nextAttemptAt, null);
});
