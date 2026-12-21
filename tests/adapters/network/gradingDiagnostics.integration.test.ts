import { expect, it, vi } from 'vitest';
import { createGradingProvider } from '../../../src/correction/adapters/ai/gradingProvider.ts';
import { gradeDiagramImages } from '../../../src/correction/ports/gradeDiagramImages.ts';
import { clearNetworkHistory, installNetworkInspector, loadNetworkHistory } from '../../../src/shared/adapters/network/networkInspector.ts';
import { loadGradingHistory } from '../../../src/shared/adapters/network/gradingHistory.ts';
import { isExportableNetworkError, isRecoveredNetworkAnomaly } from '../../../src/shell/domain/networkErrorExport.ts';
import { summarizeGradingDiagnostics } from '../../../src/shell/domain/gradingObservability.ts';

it('keeps HTTP, syntax, grading and retry outcomes correlated for parallel subcriteria', async () => {
  const seen = new Map<string, number>();
  const entered = new Set<string>();
  let release!: () => void;
  const initialWave = new Promise<void>(resolve => { release = resolve; });
  const reply = (id: string, output_text: string) => Response.json({
    id: 'resp_' + id, status: 'completed', output_text, usage: { input_tokens: 50, output_tokens: 20 },
  });
  const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    if (!body.store) return reply('probe', 'OK');
    const prompt: string = body.input[0].content.find((part: { type: string }) => part.type === 'input_text').text;
    const schema = JSON.parse(prompt.split('\nRéponds avec un JSON conforme à ce schéma :\n')[1].split('\n')[0]);
    if (schema.properties.points) return reply('targeted', '{"points":0.5,"evidence":"Titre visible"}');
    const [criterion] = Object.keys(schema.properties.criteria.properties);
    const [leaf] = Object.keys(schema.properties.criteria.properties[criterion].properties.subcriteria.properties);
    const call = (seen.get(leaf) ?? 0) + 1;
    seen.set(leaf, call);
    if (call === 1) {
      entered.add(leaf);
      if (entered.size === 4) release();
      await initialWave;
    }
    const response = JSON.stringify({ criteria: { [criterion]: {
      evidence: 'Observation scientifique privée', confidence: 'high', questionForTeacher: '',
      subcriteria: { [leaf]: { points: leaf === 'out-of-range' ? 2 : 0.5, evidence: 'Titre visible' } },
    } } });
    if (leaf === 'failed' || (leaf === 'retry' && call <= 2)) return reply(leaf + call, '{"criteria":');
    return reply(leaf + call, leaf === 'local' ? response.slice(0, -1) : response);
  });
  const values = new Map<string, string>();
  vi.stubGlobal('window', {
    fetch: fetchMock, location: { origin: 'http://localhost' }, dispatchEvent: vi.fn(),
    localStorage: { getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) },
  });
  vi.stubGlobal('CustomEvent', class { constructor(public type: string) {} });
  clearNetworkHistory();
  const restore = installNetworkInspector();
  try {
    const createProvider = () => createGradingProvider({ endpoint: 'http://localhost:1234/v1/responses', apiCompatible: true,
      analysisModel: 'qwen', correctionMethod: 'generative' }, window.fetch);
    const leaves = ['local', 'out-of-range', 'retry', 'failed'];
    const proposal = await gradeDiagramImages(createProvider(), {
      rubric: { title: 'Schéma', criteria: [{ id: 'c', title: 'Titre', description: '', maxPoints: 4,
        subcriteria: leaves.map(id => ({ id, title: id, description: '', maxPoints: 1 })),
      }] },
      question: '', images: [{ base64: 'AAAA', mimeType: 'image/png' }],
      execution: { level: 4, granularity: 'subcriterion', createProvider },
    }, true);
    expect(proposal).toMatchObject({ scoreIncomplete: true });
    const targets = loadGradingHistory().sort((left, right) => left.target.index! - right.target.index!);
    expect(targets.map(group => [group.result, group.attempts, group.calls.length])).toEqual([
      ['validated', 1, 1], ['validated', 1, 2], ['validated', 2, 3], ['failed', 3, 6],
    ]);
    expect(new Set(targets.map(group => group.target.correctionId)).size).toBe(1);
    expect(new Set(targets.map(group => group.target.targetId)).size).toBe(4);
    expect(targets[1]?.calls[0]).toMatchObject({ syntax: 'valid', validation: 'invalid' });
    expect(targets[1]?.calls[1]).toMatchObject({ purpose: 'repair', syntax: 'valid', validation: 'valid' });
    expect(targets[2]?.calls[0]).toMatchObject({ syntax: 'invalid', validation: 'not-run', failure: 'syntax' });
    expect(targets[3]).toMatchObject({ failure: 'syntax', retryStopped: 'exhausted' });
    expect(summarizeGradingDiagnostics(targets)).toMatchObject({
      directlyValid: 3, repaired: 1, avoided: 1, generativeRepairs: 5, relaunches: 3, finalFailures: 1, recovered: 3,
      validatedLeaves: 3, finishedLeaves: 4, leafValidationRate: 75,
    });
    await vi.waitFor(() => {
      const logs = loadNetworkHistory().filter(log => log.grading?.call);
      expect(logs).toHaveLength(12);
      const repaired = logs.find(log => log.grading?.target.target.index === 1)!;
      expect(repaired).toMatchObject({ status: 200, responsesDiagnostics: { outcome: 'json-repairable' },
        grading: { call: { syntax: 'repairable', repair: 'missing-root-brace', validation: 'valid' } } });
      expect(JSON.parse(repaired.normalizedBody!)).toHaveProperty('criteria');
      expect(isRecoveredNetworkAnomaly(repaired)).toBe(true);
      expect(isExportableNetworkError(repaired)).toBe(false);
      expect(logs.filter(isExportableNetworkError)).toHaveLength(6);
      expect(logs.filter(isRecoveredNetworkAnomaly)).toHaveLength(5);
    });
    expect(values.get('companion-correcteur:grading-diagnostics:v1')).not.toContain('Observation scientifique privée');
    expect(values.get('companion-correcteur:network-inspector:v1')).not.toContain('normalizedBody');
  } finally {
    restore();
    vi.unstubAllGlobals();
  }
});
