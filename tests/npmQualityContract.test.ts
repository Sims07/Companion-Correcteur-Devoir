import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');
type Dependencies = Record<string, string>;
type Manifest = { dependencies: Dependencies; devDependencies: Dependencies; scripts: Record<string, string> };
const manifest: Manifest = JSON.parse(read('package.json'));
const lock: { lockfileVersion: number; packages: Record<string, { name?: string; version?: string; dependencies?: Dependencies; devDependencies?: Dependencies }> } =
  JSON.parse(read('package-lock.json'));

describe('reproducible npm and lint contracts', () => {
  it('pins every direct dependency and records the identical version in the lockfile', () => {
    expect(lock.lockfileVersion).toBeGreaterThanOrEqual(3);
    for (const section of ['dependencies', 'devDependencies'] as const) {
      expect(lock.packages[''][section]).toEqual(manifest[section]);
      for (const [name, version] of Object.entries(manifest[section])) {
        const entry = lock.packages['node_modules/' + name];
        const pin = name === 'typescript-compiler' ? version.replace(/^npm:typescript@/, '') : version;
        if (name === 'typescript-compiler') {
          expect(version).toBe('npm:typescript@' + pin);
          expect(entry.name).toBe('typescript');
          expect(manifest.scripts.typecheck).toContain('node_modules/typescript-compiler/bin/tsc');
        }
        expect(pin, name).toMatch(/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/);
        expect(entry?.version, name).toBe(pin);
      }
    }
  });

  it.each(['.github/workflows/tests.yml', '.github/workflows/deploy-pages.yml'])(
    'enforces npm ci and lint in %s', workflow => {
      const source = read(workflow);
      expect(source).toMatch(/run: npm ci\s*$/m);
      expect(source).not.toMatch(/run: npm install\s*$/m);
      expect(source).toMatch(/run: npm run lint\s*$/m);
    },
  );

  it('actually rejects debugger, var and unreachable code in TypeScript', async () => {
    const eslint = new ESLint({ cwd: fileURLToPath(root) });
    const [result] = await eslint.lintText('var value = 1; debugger; function run() { return value; value++; }', {
      filePath: 'src/shared/domain/lint-contract-fixture.ts',
    });
    expect(result.messages.map(message => message.ruleId)).toEqual(expect.arrayContaining([
      'no-var', 'no-debugger', 'no-unreachable',
    ]));
    expect(result.errorCount).toBe(3);
  });

  it('rejects a conditional React hook', async () => {
    const eslint = new ESLint({ cwd: fileURLToPath(root) });
    const [result] = await eslint.lintText(
      "import { useState } from 'react'; export function View({ enabled }: { enabled: boolean }) { if (enabled) useState(0); return null; }",
      { filePath: 'src/shared/ui/lint-contract-fixture.tsx' },
    );
    expect(result.messages).toEqual(expect.arrayContaining([
      expect.objectContaining({ ruleId: 'react-hooks/rules-of-hooks', severity: 2 }),
    ]));
  });

  it('rejects a missing React hook dependency', async () => {
    const eslint = new ESLint({ cwd: fileURLToPath(root) });
    const [result] = await eslint.lintText(
      "import { useEffect } from 'react'; export function View({ value }: { value: string }) { useEffect(() => { console.log(value); }, []); return null; }",
      { filePath: 'src/shared/ui/lint-contract-fixture.tsx' },
    );
    expect(result.messages).toEqual(expect.arrayContaining([
      expect.objectContaining({ ruleId: 'react-hooks/exhaustive-deps', severity: 2 }),
    ]));
  });

  it('accepts clean TypeScript and TSX', async () => {
    const eslint = new ESLint({ cwd: fileURLToPath(root) });
    for (const [filePath, source] of [
      ['src/shared/domain/lint-contract-fixture.ts', 'const value: number = 1; export { value };'],
      ['src/shared/ui/lint-contract-fixture.tsx', 'export const View = () => <div>OK</div>;'],
    ]) {
      const [result] = await eslint.lintText(source, { filePath });
      expect(result.messages).toEqual([]);
    }
  });
});
