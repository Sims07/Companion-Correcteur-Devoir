import { readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');

describe('application design-system integration', () => {
  it('loads the shared application theme after the foundational tokens and controls', () => {
    const entrypoint = read('src/main.tsx');
    const tokensIndex = entrypoint.indexOf("./shared/ui/design-system/tokens.css");
    const controlsIndex = entrypoint.indexOf("./shared/ui/design-system/controls.css");
    const themeIndex = entrypoint.indexOf("./shared/ui/design-system/application-theme.css");

    expect(tokensIndex).toBeGreaterThan(-1);
    expect(controlsIndex).toBeGreaterThan(tokensIndex);
    expect(themeIndex).toBeGreaterThan(controlsIndex);
  });

  it('uses shared semantic tokens across correction, evaluation and observability surfaces', () => {
    const theme = read('src/shared/ui/design-system/application-theme.css');

    for (const selector of [
      '.app-shell',
      '.evaluation-workspace-shell',
      '.evaluation-step-nav button',
      '.evaluation-config-workspace',
      '.evaluation-results-workspace',
      '.evaluation-history-option',
      '.view-switch',
      '.panel',
      '.assignment-overview-card',
      '.teacher-workspace-navigation',
      '.teacher-copy-rail',
      '.copy-review-header',
      '.observability-workspace',
      '.observability-panel',
      '.observability-kpi',
      '.memory-panel',
    ]) {
      expect(theme).toContain(selector);
    }

    expect(theme).toContain('var(--ds-color-surface-subtle)');
    expect(theme).toContain('var(--ds-color-border)');
    expect(theme).toContain('var(--ds-radius-lg)');
    expect(theme).toContain('var(--ds-focus-ring)');
    expect(theme).toContain('.view-switch-button.active');
    expect(theme).toContain('.evaluation-history-option.is-selected');
  });

  it('keeps interactive states accessible and respects reduced-motion preferences', () => {
    const theme = read('src/shared/ui/design-system/application-theme.css');

    expect(theme).toContain(':focus-visible');
    expect(theme).toContain(':disabled');
    expect(theme).toContain('@media (max-width: 760px)');
    expect(theme).toContain('@media (prefers-reduced-motion: reduce)');
  });
});

describe('light-only palette', () => {
  const designSystem = join('src', 'shared', 'ui', 'design-system');
  const themePath = join(designSystem, 'application-theme.css');
  const tokenPath = join(designSystem, 'tokens.css');
  const cssFiles = readdirSync('src', { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && extname(entry.name) === '.css')
    .map(entry => join(entry.parentPath, entry.name));
  const css = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, '');

  it('pins the native scheme to light and keeps scheme selection out of feature styles', () => {
    expect(read('index.html')).toContain('<meta name="color-scheme" content="only light" />');
    expect(css(themePath)).toMatch(/:root\s*\{\s*color-scheme:\s*only light\s*;/);

    for (const path of cssFiles) {
      const stylesheet = css(path);
      expect(stylesheet, path).not.toMatch(/prefers-color-scheme|\[\s*data-(?:theme|color-scheme)\b|\.(?:dark(?:-mode|-theme)?|theme-dark)(?![\w-])/i);
      expect(stylesheet.match(/(?<![\w-])color-scheme\s*:[^;{}]+/gi) ?? [], path)
        .toEqual(path === themePath ? ['color-scheme: only light'] : []);
    }
  });

  it('defines shared tokens and palettes in a single stylesheet', () => {
    const colorLiteral = /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i;

    expect(css(tokenPath)).toMatch(/:root\s*\{[^}]*--ds-color-surface-subtle:[^}]*--ds-color-border:/);
    expect(css(themePath)).toContain('--surface-subtle: var(--ds-color-surface-subtle);');
    expect(css(themePath)).toContain('--text-secondary: var(--ds-color-text-muted);');

    for (const path of cssFiles.filter(path => path !== tokenPath)) {
      const stylesheet = css(path);
      const localProperties = [...stylesheet.matchAll(/(?:^|(?<=[;{}]))\s*(--[\w-]+)\s*:\s*([^;{}]+)/gm)];
      if (!path.startsWith(designSystem + '/')) {
        expect(localProperties.map(([, property]) => property).filter(property => property.startsWith('--ds-')), path).toEqual([]);
      }
      const localPalettes = localProperties.filter(([, , value]) => colorLiteral.test(value));
      expect(localPalettes.map(([, property]) => property), path).toEqual([]);
    }

    for (const path of [
      themePath,
      'src/shell/ui/TeacherAiSettings.css',
      'src/shared/ui/components/AiConfigurationFields.css',
    ]) {
      const stylesheet = css(path);
      expect(stylesheet, path).not.toMatch(colorLiteral);
      expect(stylesheet, path).toMatch(/var\(--ds-color-/);
    }
  });

  it('keeps the active, inactive and disabled switch styles in the shared controls', () => {
    const controls = css(join(designSystem, 'controls.css'));
    expect(controls).toMatch(/\[role="switch"\]\s*\{[^}]*background-color: var\(--ds-switch-off\)/);
    expect(controls).toMatch(/\[role="switch"\]:checked\s*\{[^}]*background-color: var\(--ds-switch-on\);[^}]*box-shadow: var\(--ds-switch-halo\)/);
    expect(controls).toMatch(/\[role="switch"\]:disabled[^}]*box-shadow: none/);
  });
});
