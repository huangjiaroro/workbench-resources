import {isAbsolute, relative, resolve, sep} from 'node:path';
import type {RuntimePaths} from './types.ts';

const pathField = /(?:path|directory|root|file)$/i;
function mapPaths(value: unknown, convert: (path: string) => string, key = ''): unknown {
  if (typeof value === 'string') return pathField.test(key) ? convert(value) : value;
  if (Array.isArray(value)) return value.map(item => mapPaths(item, convert, key));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, mapPaths(item, convert, name)]));
  return value;
}

export function compactRuntimePaths(value: unknown, roots: RuntimePaths): unknown {
  const entries = Object.entries(roots).sort((a,b) => b[1].length-a[1].length);
  return mapPaths(value, path => {
    if (!isAbsolute(path)) return path;
    for (const [name, root] of entries) {
      const local = relative(root, path);
      if (!local) return '${'+name+'}';
      if (!isAbsolute(local) && local !== '..' && !local.startsWith('..'+sep)) return '${'+name+'}/'+local.split(sep).join('/');
    }
    return path;
  });
}

export function expandRuntimePath(path: string, roots: RuntimePaths): string {
  const match = /^\$\{(WB_DATA|WB_SESSION_ROOT|WB_PROJECT_ROOT|WB_TASK_ROOT)\}(?:[\\/](.*))?$/.exec(path);
  if (!match) return path;
  const root = roots[match[1] as keyof RuntimePaths];
  if (!root) throw new Error('Runtime path root is unavailable: '+match[1]);
  const expanded = resolve(root, match[2] ?? ''), local = relative(root, expanded);
  if (isAbsolute(local) || local === '..' || local.startsWith('..'+sep)) throw new Error('Runtime path escapes its root');
  return expanded;
}

export function expandRuntimePaths(value: unknown, roots: RuntimePaths): unknown {
  return mapPaths(value, path => expandRuntimePath(path, roots));
}
