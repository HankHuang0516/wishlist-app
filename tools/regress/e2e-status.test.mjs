// What somebody without a key is told about the daily walk. GitHub, git and the clock are played by this file.
// STATUS=<another e2e-status.mjs> tries that one instead.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const status = process.env.STATUS ?? path.join(import.meta.dirname, 'e2e-status.mjs');
const folder = mkdtempSync(path.join(tmpdir(), 'e2e-status-')), file = name => path.join(folder, name);
after(() => rmSync(folder, { recursive: true, force: true }));
writeFileSync(file('play.mjs'), `const { now, answers } = JSON.parse(process.env.PLAY);
Date.now = () => Date.parse(now); globalThis.setTimeout = run => queueMicrotask(run);
globalThis.fetch = async url => { const key = Object.keys(answers).find(key => url.includes(key)), { code = 200, headers = {}, body = {} } = answers[key] ?? { code: 404 }; return new Response(JSON.stringify(body), { status: code, headers }); };`);
writeFileSync(file('git'), '#!/bin/sh\n[ -n "$KEPT" ] || { echo "fatal: no way out" >&2; exit 128; }\ncase "$*" in *show*) echo "$KEPT";; esac\n', { mode: 0o755 });

const RAW = 'raw.githubusercontent.com', RUNS = 'app-e2e.yml/runs', WORKFLOW = 'workflows/app-e2e.yml';
const refused = { code: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Date.parse('2026-12-29T04:30:00Z') / 1000) } };
const good = at => ({ project: 'wishlist', test: 'app-e2e-daily', ok: true, steps: [], untested: [], at, run: 'https://github.com/x', screenshots: [] });
const run = (started, more) => ({ id: 7, event: 'schedule', status: 'completed', conclusion: 'success', run_started_at: started, ...more });
const job = (name, conclusion = 'success', more) => ({ id: 1, name, status: conclusion ? 'completed' : 'in_progress', conclusion, steps: [{ name: 'Walk', conclusion }], ...more });
const jobs = (...list) => ({ body: { jobs: list } }), runs = (...list) => ({ body: { workflow_runs: list } });
const active = { body: { state: 'active', created_at: '2026-12-28T00:00:00Z' } }, pictures = { body: { artifacts: [{ id: 3, name: 'walk-iphone' }] } };
function ask({ at, git = '', args = [], ...answers }) {
  const done = spawnSync(process.execPath, ['--import', file('play.mjs'), status, ...args], { encoding: 'utf8', env: { PATH: folder + ':/usr/bin:/bin', KEPT: git && JSON.stringify(git), PLAY: JSON.stringify({ now: at, answers }) } });
  return { code: done.status, said: done.stdout, ...(done.stdout ? JSON.parse(done.stdout) : {}) };
}
const MORNING = '2026-12-29T01:30:00Z', AFTERNOON = '2026-12-29T04:01:00Z', YESTERDAY = '2026-12-27T21:25:00Z';

test("today's result is read although the API answers nobody here any more", () => {
  const kept = good('2026-12-29 00:40');
  for (const way of [{ [RAW]: { body: kept } }, { git: kept }]) { const found = ask({ at: MORNING, 'api.github.com': refused, ...way }); assert.equal(found.code, 0, found.said); assert.equal(found.at, kept.at); }
  const broken = ask({ at: MORNING, 'api.github.com': refused, [RAW]: { body: { ...kept, ok: false, steps: [{ at: 'iPhone walk', step: '登出', why: 'x' }] } } });
  assert.equal(broken.code, 1); assert.equal(broken.ok, false);
  assert.equal(ask({ at: MORNING, 'api.github.com': refused, [RAW]: { body: { ...kept, untested: [{ at: 'iPhone walk', why: 'x' }] } } }).code, 3);
});
test("yesterday's good result is not today's", () => {
  const found = ask({ at: MORNING, [RAW]: { body: good('2026-12-28 05:25') }, [RUNS]: runs(run(YESTERDAY)), [WORKFLOW]: active });
  assert.equal(found.code, 4, found.said); assert.equal(found.ok, null); assert.match(found.pending, /還沒開始/); assert.equal(found.last.at, '2026-12-28 05:25');
});
test('a run that is still walking is neither well nor broken', () => {
  const found = ask({ at: MORNING, [RUNS]: runs(run('2026-12-29T00:50:00Z', { status: 'in_progress', conclusion: null }), run(YESTERDAY)), '/jobs': jobs(job('Android walk (public)'), job('iPhone walk', null)), [WORKFLOW]: active });
  assert.equal(found.code, 4, found.said); assert.equal(found.ok, null); assert.match(found.pending, /還在跑，2026-12-29 08:50 開始/);
});
test('nothing by noon is somebody\'s business', () => {
  const found = ask({ at: AFTERNOON, [RUNS]: runs(run(YESTERDAY)), [WORKFLOW]: active });
  assert.equal(found.code, 1, found.said); assert.match(found.steps[0].why, /到 12:01 還沒有.*還沒開始/);
});
test('a schedule somebody switched off is told at once', () => {
  assert.equal(ask({ at: MORNING, [RUNS]: runs(), [WORKFLOW]: { body: { state: 'disabled_manually', created_at: '2026-12-28T00:00:00Z' } } }).code, 1);
});
test('a refusal says who refused and until when', () => {
  assert.match(ask({ at: MORNING, 'api.github.com': refused }).said, /403（x-ratelimit-remaining 0，reset 2026-12-29 12:30）/);
  assert.match(ask({ at: MORNING, 'api.github.com': { code: 403 } }).said, /403（沒有 x-ratelimit 標頭/);
});
test('the last job of a run judges the others while it still runs itself', () => {
  const asked = (...list) => ask({ at: MORNING, args: ['--run', '7'], 'runs/7/jobs': jobs(...list, job('Result', null)), 'runs/7/artifacts': pictures, annotations: { body: [{ title: 'App E2E', message: '登出 | 找不到' }] }, 'runs/7': { body: run('2026-12-28T16:30:00Z', { status: 'in_progress', conclusion: null }) } });
  const well = asked(job('Android walk (public)'), job('iPhone walk')); assert.equal(well.code, 0, well.said); assert.equal(well.screenshots.length, 1); assert.equal(well.at, '2026-12-29 00:30');
  const broken = asked(job('iPhone walk', 'failure')); assert.equal(broken.code, 1); assert.deepEqual(broken.steps, [{ at: 'iPhone walk', step: '登出', why: '找不到' }]);
  assert.equal(asked(job('iPhone walk', 'cancelled', { steps: [] })).code, 3);
  const unread = ask({ at: MORNING, args: ['--run', '7'], 'api.github.com': refused }); assert.equal(unread.code, 2); assert.equal(unread.said, '');
});
