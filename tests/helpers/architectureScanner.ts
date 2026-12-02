import { readdirSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import ts from 'typescript';

export function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true })
    .flatMap(entry => {
      const path = resolve(directory, entry.name);
      return entry.isDirectory() ? sourceFiles(path)
        : /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts') ? [path] : [];
    }).sort();
}

/** Parse real TypeScript syntax, including type imports and re-exports. */
export function moduleSpecifiers(fileName: string, text: string): string[] {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true);
  const imports = new Set<string>();
  function add(node: ts.Node | undefined) {
    if (node && ts.isStringLiteralLike(node)) imports.add(node.text);
  }
  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) add(node.moduleSpecifier);
    if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      add(node.moduleReference.expression);
    }
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) add(node.argument.literal);
    if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) add(node.arguments[0]);
    ts.forEachChild(node, visit);
  }
  visit(source);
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
  if (!layer || !forbidden[layer]) return;
  if (!specifier.startsWith('.')) {
    if (['domain', 'ports', 'application'].includes(layer) &&
      /^(react(?:-dom)?|vite|@vitejs\/plugin-react|node:|pdfjs-dist)(?:\/|$)/.test(specifier)) return specifier;
    return;
  }
  const target = resolve(dirname(file), specifier);
  const [targetContext, targetLayer] = localPath(root, target);
  if (targetContext === '..' || !targetLayer) return;
  if (forbidden[layer].includes(targetLayer)) return specifier;
  // Shared and cross-context rules are covered separately by boundedContexts.test.ts.
  if (context === 'ai-engine' && ['correction', 'evaluation', 'shell'].includes(targetContext)) return specifier;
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
