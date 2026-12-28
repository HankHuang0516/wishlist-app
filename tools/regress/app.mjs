// Loads the response checks of one App version exactly as the stores ship it, and gives them a network.
import { register } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
register('./hook.mjs', import.meta.url);

export const appModule = (folder, name) => import(pathToFileURL(path.join(folder, 'mobile/src', name + '.ts')).href);

/** The App believes it talks to `address`; the requests really go to `connect`. */
export function routeRequests(address, connect, pause = 0) {
  const real = globalThis.fetch;
  let last = Promise.resolve();
  globalThis.fetch = async (input, options) => {
    const url = String(input);
    if (pause) { const turn = last.then(() => new Promise(done => setTimeout(done, pause))); last = turn; await turn; }
    if (!url.startsWith(address + '/')) return real(input, options);
    const response = await real(connect + url.slice(address.length), options);
    Object.defineProperty(response, 'url', { value: url });
    return response;
  };
}

export class Report {
  rows = [];
  async step(name, work) {
    try { const value = await work(); this.rows.push({ step: name, ok: true }); console.log('  過  ' + name); return value; }
    catch (error) {
      const why = String(error?.message ?? error).split('\n')[0].slice(0, 200) + (error?.status ? ` (HTTP ${error.status}${error.code ? ' ' + error.code : ''})` : '');
      this.rows.push({ step: name, ok: false, why }); console.log('  壞  ' + name + ' | ' + why); return undefined;
    }
  }
  finish() { process.stdout.write('RESULT ' + JSON.stringify({ rows: this.rows, shots: this.shots ?? [] }) + '\n', () => process.exit(this.rows.length && this.rows.every(row => row.ok) ? 0 : 1)); }
}
export function need(value, why = '前一步沒過，這一步沒辦法測') { if (!value) throw new Error(why); return value; }
