import { readdirSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { parse } from '@typescript-eslint/parser';

export function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true })
    .flatMap(entry => {
      const path = resolve(directory, entry.name);
      return entry.isDirectory() ? sourceFiles(path)
        : /\.(?:[cm]?ts|tsx)$/.test(entry.name) ? [path] : [];
    }).sort();
}

type AstNode = Record<string, unknown>;
function asNode(value: unknown): AstNode | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as AstNode : undefined;
}

/** Parse actual syntax, not source-text regexes: comments and ordinary strings are ignored. */
export function moduleSpecifiers(fileName: string, text: string): string[] {
  const ast = parse(text, { filePath: fileName, sourceType: 'module', ecmaFeatures: { jsx: fileName.endsWith('.tsx') } });
  const imports = new Set<string>();
  function add(value: unknown) {
    const node = asNode(value);
    if (!node) return;
    if (node.type === 'Literal' && typeof node.value === 'string') imports.add(node.value);
    else if (node.type === 'TSLiteralType') add(node.literal);
    else if (node.type === 'TemplateLiteral' && Array.isArray(node.expressions) && node.expressions.length === 0 &&
      Array.isArray(node.quasis) && node.quasis.length === 1) {
      const cooked = asNode(asNode(node.quasis[0])?.value)?.cooked;
      if (typeof cooked === 'string') imports.add(cooked);
    }
  }
  function visit(value: unknown) {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    const node = asNode(value);
    if (!node || typeof node.type !== 'string') return;
    switch (node.type) {
      case 'ImportDeclaration':
      case 'ExportNamedDeclaration':
      case 'ExportAllDeclaration':
      case 'ImportExpression':
        add(node.source);
        break;
      case 'TSImportType':
        add(node.source ?? node.argument ?? node.parameter);
        break;
      case 'TSExternalModuleReference':
        add(node.expression);
        break;
      case 'CallExpression': {
        const callee = asNode(node.callee);
        if ((callee?.type === 'Import' || (callee?.type === 'Identifier' && callee.name === 'require')) &&
          Array.isArray(node.arguments)) add(node.arguments[0]);
        break;
      }
    }
    for (const [key, child] of Object.entries(node)) {
      if (key !== 'parent') visit(child);
    }
  }
  visit(ast);
  return [...imports];
}

const forbidden: Readonly<Record<string, readonly string[]>> = {
  domain: ['ui', 'adapters', 'application', 'ports'],
  ports: ['ui', 'adapters', 'application'],
  application: ['ui', 'adapters'],
  adapters: ['ui', 'application'],
  ui: ['adapters'],
};

function localPath(root: string, path: string): string[] {
  return relative(root, path).split(sep);
}

export function forbiddenDependency(root: string, file: string, specifier: string): string | undefined {
  const [context, layer] = localPath(root, file);
  if (!layer) return;
  if (!specifier.startsWith('.')) {
    if (['domain', 'ports', 'application'].includes(layer) &&
      /^(?:node:|(?:react(?:-dom)?|vite|@vitejs\/plugin-react|pdfjs-dist)(?:\/|$))/.test(specifier)) return specifier;
    return;
  }
  const target = resolve(dirname(file), specifier);
  const [targetContext, targetLayer] = localPath(root, target);
  if (targetContext === '..' || !targetLayer) return;
  if (forbidden[layer]?.includes(targetLayer)) return specifier;
  if (context === 'ai-engine' && ['correction', 'evaluation', 'shell'].includes(targetContext)) return specifier;
  // Other shared and cross-context rules are covered by boundedContexts.test.ts.
  return;
}

export function scanArchitecture(root: string): string[] {
  return sourceFiles(root).flatMap(file =>
    moduleSpecifiers(file, readFileSync(file, 'utf8')).flatMap(specifier =>
      forbiddenDependency(root, file, specifier)
        ? [`${localPath(root, file).join('/')} -> ${specifier}`] : [],
    ),
  ).sort();
}

/** Report both regressions and obsolete debt entries. */
export function architectureDebtChanges(actual: readonly string[], legacy: readonly string[]) {
  const actualSet = new Set(actual);
  const legacySet = new Set(legacy);
  return {
    newViolations: actual.filter(edge => !legacySet.has(edge)).sort(),
    resolvedViolations: legacy.filter(edge => !actualSet.has(edge)).sort(),
  };
}
