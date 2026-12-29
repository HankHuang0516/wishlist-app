// How did the last daily walk of the store App go? Reads only what GitHub shows everyone: no key, nothing is changed.
//
//   node tools/regress/e2e-status.mjs             the last daily run (or one started by hand on main); none within 26 hours counts as failed
//   node tools/regress/e2e-status.mjs --run <id>  one particular run, whatever its age
//
// Prints one line of JSON, and ends with 1 when somebody should look, 3 when nothing was found broken but a part was not walked.
const REPO = 'HankHuang0516/wishlist-app', WORKFLOW = 'app-e2e.yml', HOURS = 26;
const page = `https://github.com/${REPO}/actions/`;

async function read(route) {
  for (let turn = 1; ; turn++) {
    try {
      const answer = await fetch(`https://api.github.com/repos/${REPO}/${route}`, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20000) });
      if (!answer.ok) throw new Error('GitHub 回應 ' + answer.status);
      return await answer.json();
    } catch (error) { if (turn === 3) throw new Error('讀不到 GitHub 的執行結果：' + error.message); await new Promise(done => setTimeout(done, turn * 5000)); }
  }
}
const hoursSince = time => (Date.now() - Date.parse(time)) / 3600000;
const taipei = time => new Date(Date.parse(time) + 8 * 3600000).toISOString().slice(0, 16).replace('T', ' ');

async function status(id) {
  const workflow = await read('actions/workflows/' + WORKFLOW);
  const run = id ? await read('actions/runs/' + id) : (await read(`actions/workflows/${WORKFLOW}/runs?branch=main&status=completed&per_page=20`)).workflow_runs.find(done => ['schedule', 'workflow_dispatch'].includes(done.event));
  const steps = [], untested = [];
  if (!id && workflow.state !== 'active') steps.push({ step: '每日排程', why: '排程被停用了（' + workflow.state + '）' });
  // The day it was added there is nothing to read yet.
  if (!run) { if (hoursSince(workflow.created_at) > HOURS) steps.push({ step: '每日排程', why: '從來沒有跑過' }); return { steps, note: '還沒有每日執行' }; }
  if (!id && hoursSince(run.run_started_at) > HOURS) steps.push({ step: '每日排程', why: `已經 ${Math.floor(hoursSince(run.run_started_at))} 小時沒有跑完一次` });
  if (run.conclusion !== 'success') {
    const failed = (await read(`actions/runs/${run.id}/jobs?per_page=100`)).jobs.filter(job => !['success', 'skipped'].includes(job.conclusion));
    for (const job of failed) {
      if (!job.steps.length) { untested.push({ at: job.name, why: 'GitHub 沒有排到機器，這一段沒有測；在那次執行的頁面按 Re-run failed jobs 可以再排一次' }); continue; }
      // run.mjs leaves a note for every step that failed; without one the walk itself did not get going.
      const notes = (await read(`check-runs/${job.id}/annotations?per_page=100`)).filter(note => note.title === 'App E2E');
      steps.push(...(notes.length ? notes.map(note => { const [step, ...why] = note.message.split(' | '); return { at: job.name, step, why: why.join(' | ') }; })
        : [{ at: job.name, step: job.steps.find(step => step.conclusion === 'failure')?.name ?? '整段', why: job.conclusion }]));
    }
    if (!failed.length) steps.push({ step: '整段', why: String(run.conclusion ?? run.status) });
  }
  const pictures = (await read(`actions/runs/${run.id}/artifacts?per_page=100`)).artifacts.filter(item => item.name.startsWith('walk-') && !item.expired);
  return { steps, untested, at: taipei(run.run_started_at), conclusion: run.conclusion, run: page + 'runs/' + run.id, screenshots: pictures.map(item => ({ name: item.name, link: `${page}runs/${run.id}/artifacts/${item.id}` })) };
}

const [option, id] = process.argv.slice(2);
if (option && (option !== '--run' || !/^\d+$/.test(id ?? ''))) { console.error('用法：node tools/regress/e2e-status.mjs [--run <執行編號>]'); process.exit(2); }
const result = await status(id).catch(error => ({ steps: [{ step: '讀取結果', why: error.message }] }));
console.log(JSON.stringify({ project: 'wishlist', test: 'app-e2e-daily', ok: !result.steps.length && !result.untested?.length, ...result }));
process.exitCode = result.steps.length ? 1 : result.untested?.length ? 3 : 0;
