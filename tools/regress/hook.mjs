// The App's modules are TypeScript, and import each other without a file ending, as its bundler allows.
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
let typescript;
// Without the server's packages Node's own TypeScript support is used; it is enough for the public check.
try { typescript = createRequire(new URL('../../server/package.json', import.meta.url))('typescript'); } catch { /* not installed */ }
export async function resolve(specifier, context, next) {
  if (specifier.startsWith('.') && context.parentURL) for (const end of ['.ts', '.tsx', '/index.ts']) {
    const url = new URL(specifier + end, context.parentURL);
    if (existsSync(fileURLToPath(url))) return { url: url.href, format: 'module-typescript', shortCircuit: true };
  }
  return next(specifier, context);
}
export async function load(url, context, next) {
  if (!typescript || !/\.tsx?$/.test(url)) return next(url, context);
  const { ModuleKind, ScriptTarget, JsxEmit } = typescript;
  const { outputText } = typescript.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), { compilerOptions: { module: ModuleKind.ESNext, target: ScriptTarget.ES2023, jsx: JsxEmit.React } });
  return { format: 'module', source: outputText, shortCircuit: true };
}
