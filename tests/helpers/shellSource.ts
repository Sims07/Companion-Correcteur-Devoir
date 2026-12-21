import { readFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';

/** Inspect only modules reachable through the shell's static or lazy imports. */
export function shellSource() {
  const root = resolve('src/shell/ui');
  const sources = new Map<string, string>();
  function visit(path: string) {
    if (!path.startsWith(root + sep) || sources.has(path)) return;
    const source = readFileSync(path, 'utf8');
    sources.set(path, source);
    for (const match of source.matchAll(/(?:^import (?!type )[^;]*? from |import\()'(\.\.?\/[^']+\.tsx?)'/gm)) {
      visit(resolve(dirname(path), match[1]));
    }
  }
  visit(resolve(root, 'App.tsx'));
  return [...sources.values()].join('\n');
}
