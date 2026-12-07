import { describe, expect, it } from 'vitest';
import { buildScientificDiagramFixtureReport } from '../../../src/evaluation/domain/scientificDiagramFixtures.ts';
import { identifyRadarResumeSlots, radarExecutionFingerprint } from '../../../src/evaluation/domain/radarCampaignResume.ts';
import type { DiagramLabReport } from '../../../src/evaluation/domain/diagramLabHistory.ts';

function reportWithSlots() {
  const report = buildScientificDiagramFixtureReport([], 3, '2026-11-28T10:00:00Z');
  for (const item of report.cases) {
    if (!['A', 'B', 'C'].includes(item.caseId)) continue;
    item.experiments = Array.from({ length: 3 }, (_, index) => ({
      profileId: 'profile-qwen', profileName: 'Qwen', method: 'direct-image-generative',
      repetition: index + 1, status: item.caseId === 'A' && index === 0 ? 'failed' : 'success',
    })) as typeof item.experiments;
  }
  return report;
}

describe('radar campaign recovery', () => {
  it('finds only failed or missing A/B/C passages for the selected profile and method', () => {
    const report = reportWithSlots();
    expect(identifyRadarResumeSlots(report, 'profile-qwen', 'direct-image-generative', 'reference'))
      .toEqual([{ caseId: 'A', repetition: 1, method: 'direct-image-generative', previousStatus: 'failed' }]);
    const caseC = report.cases.find(item => item.caseId === 'C')!;
    caseC.experiments = caseC.experiments.filter(run => run.repetition !== 3);
    expect(identifyRadarResumeSlots(report, 'profile-qwen', 'direct-image-generative', 'reference'))
      .toContainEqual({ caseId: 'C', repetition: 3, method: 'direct-image-generative', previousStatus: 'missing' });
    const exhausted = { ...report, resumeHistory: [1, 2].map((_, index) => ({ caseId: 'A', repetition: 1,
      method: 'direct-image-generative', replacedStatus: 'failed', replacedAt: '2026-11-28T10:0' + index + ':00Z' })) } as DiagramLabReport;
    expect(identifyRadarResumeSlots(exhausted, 'profile-qwen', 'direct-image-generative', 'reference'))
      .not.toContainEqual(expect.objectContaining({ caseId: 'A', repetition: 1 }));
    expect(identifyRadarResumeSlots(report, 'another-profile', 'direct-image-generative', 'reference')).toEqual([]);
  });

  it('hashes execution inputs deterministically and changes when settings change', async () => {
    const input = { configuration: { endpoint: 'http://localhost:1234', apiKey: 'secret', model: 'qwen', temperature: 0.2 },
      protocol: 'reference' as const, method: 'direct-image-generative', plannedRepetitions: 3,
      caseIds: ['A', 'B', 'C'], rubric: { criteria: ['drawing'] }, protocolId: 'protocol-v1' };
    const first = await radarExecutionFingerprint(input);
    const reordered = await radarExecutionFingerprint({ ...input, configuration: { temperature: 0.2, model: 'qwen', apiKey: 'secret', endpoint: 'http://localhost:1234' } });
    const changed = await radarExecutionFingerprint({ ...input, configuration: { ...input.configuration, temperature: 0.7 } });
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(reordered).toBe(first);
    expect(changed).not.toBe(first);
    expect(first).not.toContain('secret');
  });
});

it('does not resume historical Think ON profiles under the old execution policy', async () => {
  const input = { configuration: { analysisThinking: true, analysisReasoningEffort: 'medium' },
    protocol: 'reference' as const, method: 'direct-image-generative', plannedRepetitions: 3,
    caseIds: ['A', 'B', 'C'], rubric: {}, protocolId: 'v9' };
  const stable = (value: unknown): unknown => Array.isArray(value) ? value.map(stable)
    : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key =>
      [key, stable((value as Record<string, unknown>)[key])])) : value;
  const oldFingerprint = async (value: unknown) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
    new TextEncoder().encode(JSON.stringify(stable(value)))))).map(byte => byte.toString(16).padStart(2, '0')).join('');
  expect(await radarExecutionFingerprint(input)).not.toBe(await oldFingerprint(input));
  const off = { ...input, configuration: { ...input.configuration, analysisThinking: false } };
  expect(await radarExecutionFingerprint(off)).toBe(await oldFingerprint(off));
  const comparison = { ...input, method: 'compare-thinking' };
  expect(await radarExecutionFingerprint(comparison)).toBe(await oldFingerprint(comparison));
});
