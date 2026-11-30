import { describe, expect, it } from 'vitest';
import { resolvePublishedAppVersion } from '../scripts/publishedAppVersion.ts';

describe('published app version', () => {
  const tag = (run: number) => 'companion-auto-' + run + '-' + 'a'.repeat(40);
  it('advances the displayed patch at each new publication while respecting major/minor', () => {
    expect(resolvePublishedAppVersion('0.4.0', tag(2697))).toBe('0.4.2697');
    expect(resolvePublishedAppVersion('0.4.0', tag(2698))).toBe('0.4.2698');
    expect(resolvePublishedAppVersion('1.0.0', tag(2699))).toBe('1.0.2699');
    expect(resolvePublishedAppVersion('0.4.0', tag(2697))).toBe(resolvePublishedAppVersion('0.4.0', tag(2697)));
  });
  it('preserves local and preview versions and ignores malformed release tags', () => {
    expect(resolvePublishedAppVersion('0.4.0')).toBe('0.4.0');
    expect(resolvePublishedAppVersion('0.4.0', '')).toBe('0.4.0');
    expect(resolvePublishedAppVersion('0.4.0', 'companion-auto-0-' + 'a'.repeat(40))).toBe('0.4.0');
    expect(resolvePublishedAppVersion('0.4.0', 'invalid')).toBe('0.4.0');
  });
});
