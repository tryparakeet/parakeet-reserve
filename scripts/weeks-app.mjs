// Runs the app's own code here, so the free weeks' lists are the app's lists and not a second version of them.
//
// The app is TypeScript, written for a phone. Node 22.18 or later strips the types by itself; this adds what the app's
// own build tools do: "@/" is its src/, a file's ending can be left out, and a .json file is its data. A library that
// only a phone has is replaced by one that does nothing, since a list is counted without it.

import { existsSync, readFileSync, statSync } from 'node:fs';
import * as nodeModule from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PHONE_ONLY = 'phone-only:';
const isFile = (file) => existsSync(file) && statSync(file).isFile();

/** The names a file imports from a library, so the one that does nothing can give them. */
function importedFrom(file, library) {
  const names = new Set();
  for (const [, braces, from] of readFileSync(file, 'utf8').matchAll(/import\s+(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s*from\s*'([^']+)'/g)) {
    if (from !== library) continue;
    for (const part of braces.split(',')) {
      const name = part.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0];
      if (name) names.add(name);
    }
  }
  return [...names];
}

/** `load('engine/list.ts')` for the app whose files are under `root`: that file of its src/, with all it imports. */
export function appLoader(root) {
  if (!nodeModule.registerHooks) throw new Error(`Node ${process.version} can't run the app's code; it takes 22.18 or later.`);
  const src = path.join(root, 'src');
  const inside = pathToFileURL(`${src}/`).href;
  const fileOf = (target) => [target, `${target}.ts`, path.join(target, 'index.ts')].find(isFile);

  nodeModule.registerHooks({
    resolve(specifier, context, next) {
      if (specifier.startsWith(inside)) return { url: specifier, format: 'module-typescript', shortCircuit: true };
      const parent = context.parentURL ?? '';
      if (!parent.startsWith(inside)) return next(specifier, context);
      const from = fileURLToPath(parent);
      const own = specifier.startsWith('@/') ? path.join(src, specifier.slice(2)) : specifier.startsWith('.') ? path.resolve(path.dirname(from), specifier) : null;
      if (own === null) return { url: `${PHONE_ONLY}${specifier}?${importedFrom(from, specifier).join(',')}`, format: 'module', shortCircuit: true };
      const file = fileOf(own);
      if (!file) throw new Error(`${from} imports ${specifier}, and there's no such file in the app's src/`);
      return { url: pathToFileURL(file).href, format: file.endsWith('.json') ? 'module' : 'module-typescript', shortCircuit: true };
    },
    load(url, context, next) {
      if (url.startsWith(PHONE_ONLY)) {
        const names = url.slice(url.lastIndexOf('?') + 1).split(',').filter(Boolean);
        const nothing = 'const nothing = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => "" : nothing), apply: () => nothing, construct: () => nothing });';
        return { format: 'module', source: [nothing, 'export default nothing;', ...names.map((name) => `export const ${name} = nothing;`)].join('\n'), shortCircuit: true };
      }
      if (url.startsWith(inside) && url.endsWith('.json')) return { format: 'module', source: `export default ${readFileSync(fileURLToPath(url), 'utf8')};`, shortCircuit: true };
      return next(url, context);
    },
  });

  return (file) => import(pathToFileURL(path.join(src, file)).href);
}
