// How did today's walk of the store App go? Reads only what GitHub shows everyone: no key, nothing is changed.
//
//   node tools/regress/e2e-status.mjs             today's run (Taiwan time), the daily one or one started by hand on main
//   node tools/regress/e2e-status.mjs --run <id>  one particular run, whatever its day; app-e2e.yml keeps what this prints
//
// Prints one line of JSON. Ends with 0 all walked and well, 1 somebody should look, 3 nothing found broken but a part was
// not walked, 4 today's result is not there yet: neither well nor broken, read again later. --run: 2 when it cannot be read.
import { execFileSync } from 'node:child_process';

const REPO = 'HankHuang0516/wishlist-app', WORKFLOW = 'app-e2e.yml';
// Where the last job of app-e2e.yml leaves its result. Reading it does not count as asking the API, which answers
// everyone behind one address only 60 times an hour.
const BRANCH = 'app-e2e-result', FILE = 'daily.json', RESULT_JOB = 'Result';
// The schedule says 00:23, GitHub has been 6.5 hours late, and both phones take 2 hours at most.
const LATEST = '12:00';
const page = `https://github.com/${REPO}/actions/`;
const taipei = time => new Date(new Date(time).getTime() + 8 * 3600000).toISOString().slice(0, 16).replace('T', ' ');

/** Who refused, and until when: GitHub always says how much is left, something in between does not. */
function refusal(answer) {
  const left = answer.headers.get('x-ratelimit-remaining'), reset = Number(answer.headers.get('x-ratelimit-reset'));
  return `GitHub 回應 ${answer.status}（` + (left === null ? '沒有 x-ratelimit 標頭，可能不是 GitHub 回的，而是出網代理擋下' : `x-ratelimit-remaining ${left}${reset ? `，reset ${taipei(reset * 1000)}` : ''}`) + '）';
}
async function read(route) {
  for (let turn = 1; ; turn++) {
    let used;
    try {
      const answer = await fetch(`https://api.github.com/repos/${REPO}/${route}`, { signal: AbortSignal.timeout(20000),
        headers: { Accept: 'application/vnd.github+json', ...(process.env.GITHUB_TOKEN ? { Authorization: 'Bearer ' + process.env.GITHUB_TOKEN } : {}) } });
      if (answer.ok) return await answer.json();
      used = answer.headers.get('x-ratelimit-remaining') === '0';
      throw new Error(refusal(answer));
    } catch (error) { if (used || turn === 3) throw error; await new Promise(done => setTimeout(done, turn * 5000)); }
  }
}

/** What one run found, from its jobs, so that its own last job can ask too. */
async function judge(run) {
  const steps = [], untested = [], jobs = (await read(`actions/runs/${run.id}/jobs?per_page=100`)).jobs.filter(job => job.name !== RESULT_JOB);
  const about = { at: taipei(run.run_started_at), run: page + 'runs/' + run.id };
  if (!jobs.length || jobs.some(job => job.status !== 'completed')) return { pending: '還在跑，' + about.at + ' 開始', ...about };
  for (const job of jobs.filter(job => !['success', 'skipped'].includes(job.conclusion))) {
    if (!job.steps.length) { untested.push({ at: job.name, why: 'GitHub 沒有排到機器，這一段沒有測；在那次執行的頁面按 Re-run failed jobs 可以再排一次' }); continue; }
    // run.mjs leaves a note for every step that failed; without one the walk itself did not get going.
    const notes = (await read(`check-runs/${job.id}/annotations?per_page=100`)).filter(note => note.title === 'App E2E');
    steps.push(...(notes.length ? notes.map(note => { const [step, ...why] = note.message.split(' | '); return { at: job.name, step, why: why.join(' | ') }; })
      : [{ at: job.name, step: job.steps.find(step => step.conclusion === 'failure')?.name ?? '整段', why: job.conclusion }]));
  }
  const pictures = (await read(`actions/runs/${run.id}/artifacts?per_page=100`)).artifacts.filter(item => item.name.startsWith('walk-') && !item.expired);
  return { steps, untested, ...about, screenshots: pictures.map(item => ({ name: item.name, link: `${page}runs/${run.id}/artifacts/${item.id}` })) };
}

/** The result the last finished run left behind. A machine that may only clone can still read it with git. */
async function kept() {
  const why = [];
  try {
    const answer = await fetch(`https://raw.githubusercontent.com/${REPO}/${BRANCH}/${FILE}`, { signal: AbortSignal.timeout(20000) });
    if (!answer.ok) throw new Error(String(answer.status));
    return { last: await answer.json() };
  } catch (error) { why.push('raw.githubusercontent.com：' + error.message); }
  try {
    const git = (...args) => execFileSync('git', ['-C', import.meta.dirname, ...args], { timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    git('fetch', '-q', `https://github.com/${REPO}.git`, BRANCH);
    return { last: JSON.parse(git('show', 'FETCH_HEAD:' + FILE)) };
  } catch (error) { why.push('git：' + String(error.stderr || error.message).trim().split('\n')[0]); }
  return { why: '讀不到結果檔（' + why.join('；') + '）' };
}

async function today() {
  const now = taipei(Date.now()), ours = time => time.slice(0, 10) === now.slice(0, 10), { last, why } = await kept();
  if (last && ours(last.at)) return last;
  let pending;
  try {
    const run = (await read(`actions/workflows/${WORKFLOW}/runs?branch=main&per_page=20`)).workflow_runs.find(run => ['schedule', 'workflow_dispatch'].includes(run.event) && ours(taipei(run.run_started_at)));
    if (run) { const found = await judge(run); if (!found.pending) return found; pending = found.pending; }
    else {
      const { state } = await read('actions/workflows/' + WORKFLOW);
      if (state !== 'active') return { steps: [{ step: '每日排程', why: '排程被停用了（' + state + '）' }] };
      pending = '還沒開始';
    }
  } catch (error) { pending = '不知道是還在跑還是還沒開始：' + error.message; }
  if (why) pending += '；' + why;
  const before = last ? { last: { at: last.at, ok: last.ok, run: last.run } } : {};
  if (now.slice(11) >= LATEST) return { steps: [{ step: '今天的結果', why: `到 ${now.slice(11)} 還沒有，最晚應該在 ${LATEST} 前。${pending}` }], ...before };
  return { pending: `今天還沒有結果，不算過也不算沒過，${LATEST} 前再讀一次。${pending}`, ...before };
}

const [option, id] = process.argv.slice(2);
if (option && (option !== '--run' || !/^\d+$/.test(id ?? ''))) { console.error('用法：node tools/regress/e2e-status.mjs [--run <執行編號>]'); process.exit(2); }
try {
  const found = id ? await judge(await read('actions/runs/' + id)) : await today();
  const code = found.steps?.length ? 1 : found.pending ? 4 : found.untested?.length ? 3 : 0;
  console.log(JSON.stringify({ project: 'wishlist', test: 'app-e2e-daily', ...found, ok: code === 4 ? null : code === 0 }));
  process.exitCode = code;
} catch (error) { console.error('讀不到這次執行：' + error.message); process.exitCode = 2; }
