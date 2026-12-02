import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { architectureDebtChanges, forbiddenDependency, moduleSpecifiers, scanArchitecture, sourceFiles } from './helpers/architectureScanner.ts';

import { knownArchitectureDebt } from './helpers/knownArchitectureDebt.ts';

const root = fileURLToPath(new URL('../src/', import.meta.url));

describe('architecture scanner', () => {
  it('finds static, type, dynamic and CommonJS imports without matching comments or strings', () => {
    const source = [
      "import type { Port } from './ports';",
      "export * from './exported';",
      "import './side-effect';",
      "type T = import('./type').T;",
      "const value = import('./dynamic');",
      "const legacy = require('./legacy');",
      "import Legacy = require('./import-equals');",
      "export { type T } from './named-export';",
      "const lazy = import(`./template`);",
      "// import './comment';",
      "const text = \"import './string'\";",
    ].join('\n');
    expect(moduleSpecifiers('fixture.ts', source)).toEqual([
      './ports', './exported', './side-effect', './type', './dynamic', './legacy',
      './import-equals', './named-export', './template',
    ]);
  });

  it.each([
    ['correction/domain/new.ts', '../adapters/storage'],
    ['correction/domain/new.ts', '../ports/repository'],
    ['evaluation/application/new.ts', '../ui/component'],
    ['evaluation/ui/new.tsx', '../adapters/http'],
    ['ai-engine/domain/new.ts', '../../correction/api/index.ts'],
    ['shell/ports/new.ts', '../application/service'],
    ['shared/domain/new.ts', 'react'],
    ['shared/domain/new.ts', 'node:fs'],
    ['ai-engine/api/new.ts', '../../evaluation/api/index.ts'],
    ['correction/adapters/new.ts', '../application/service'],
  ])('rejects %s importing %s', (file, specifier) => {
    expect(forbiddenDependency(root, resolve(root, file), specifier)).toBe(specifier);
  });

  it.each([
    ['correction/application/new.ts', '../ports/repository'],
    ['evaluation/ui/new.tsx', '../application/service'],
    ['correction/adapters/new.ts', '../ports/repository'],
    ['correction/domain/new.ts', '../../shared/domain/score'],
    ['correction/domain/new.ts', '../../ai-engine/api/profile.ts'],
  ])('allows %s importing %s', (file, specifier) => {
    expect(forbiddenDependency(root, resolve(root, file), specifier)).toBeUndefined();
  });

  it('identifies new forbidden edges and removes obsolete exceptions', () => {
    expect(architectureDebtChanges(['existing', 'new'], ['existing', 'resolved'])).toEqual({
      newViolations: ['new'],
      resolvedViolations: ['resolved'],
    });
    expect(architectureDebtChanges(['existing'], ['existing'])).toEqual({
      newViolations: [], resolvedViolations: [],
    });
  });

  it('discovers the full source tree and enforces the layer boundaries', () => {
    const files = sourceFiles(root);
    for (const context of ['ai-engine', 'correction', 'evaluation', 'shared', 'shell']) {
      expect(files.some(file => file.startsWith(resolve(root, context) + sep))).toBe(true);
    }
    expect(architectureDebtChanges(scanArchitecture(root), knownArchitectureDebt)).toEqual({
      newViolations: [], resolvedViolations: [],
    });
  }, 30_000); // Parsing the full repository under parallel CI load can exceed 5s.
});
