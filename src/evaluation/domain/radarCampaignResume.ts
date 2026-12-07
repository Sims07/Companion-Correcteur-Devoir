import type { DiagramLabReport, DiagramLabProtocol } from './diagramLabHistory.ts';

export interface RadarResumeSlot {
  caseId: string;
  repetition: number;
  method: string;
  previousStatus: 'missing' | 'failed';
}

export const radarProtocolCases: Record<Exclude<DiagramLabProtocol, 'personal'>, readonly string[]> = {
  reference: ['A', 'B', 'C'], arrows: ['D', 'E'], classroom: ['R1', 'R2', 'R3'],
  semantic: ['S0', 'S1', 'S2', 'S3', 'S4', 'S5'], graph: ['S0', 'S1', 'S2', 'S3', 'S4', 'S5'],
};

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value as Record<string, unknown>).sort()
    .map(key => [key, stable((value as Record<string, unknown>)[key])]));
}

/** Hash the effective run inputs without persisting endpoints, credentials, or copies. */
export async function radarExecutionFingerprint(input: {
  configuration: unknown; protocol: Exclude<DiagramLabProtocol, 'personal'>; method: string;
  plannedRepetitions: number; caseIds: readonly string[]; rubric: unknown; protocolId: string;
}): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  // Old archives could contain Think OFF proposals despite a saved Think ON
  // profile. Do not mix those passages with the corrected execution policy.
  const thinkingEnabled = Boolean(input.configuration && typeof input.configuration === 'object'
    && 'analysisThinking' in input.configuration && input.configuration.analysisThinking === true);
  const policyInput = thinkingEnabled && input.method !== 'compare-thinking'
    ? { ...input, reasoningPolicy: 'respect-profile-v2' } : input;
  const bytes = new TextEncoder().encode(JSON.stringify(stable(policyInput)));
  const digest = await subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export function resumeFingerprintKey(profileId: string, method: string): string {
  return profileId + '::' + method;
}

export function identifyRadarResumeSlots(report: DiagramLabReport, profileId: string, method: string,
  protocol: DiagramLabProtocol): RadarResumeSlot[] {
  if (protocol === 'personal' || !('cases' in report) || report.format !== 'companion-scientific-diagram-fixture-report' &&
    report.format !== 'companion-scientific-diagram-sensitivity-report' && report.format !== 'companion-scientific-diagram-blind-graph-report') return [];
  const cases = report.cases as readonly { caseId: string; experiments: readonly Record<string, unknown>[] }[];
  if (!cases.some(item => item.experiments.some(run => run.profileId === profileId))) return [];
  const methods = method ? [method] : [...new Set(cases.flatMap(item => item.experiments
    .filter(run => run.profileId === profileId).map(run => typeof run.method === 'string' ? run.method : '').filter(Boolean)))];
  const history = (report as DiagramLabReport & { resumeHistory?: Array<{ caseId: string; repetition: number; method: string }> }).resumeHistory ?? [];
  return radarProtocolCases[protocol].flatMap(caseId => {
    const runs = cases.find(item => item.caseId === caseId)?.experiments ?? [];
    return methods.flatMap(activeMethod => {
      const methodExpected = new Map<number, 'missing' | 'failed' | 'success'>();
      for (let repetition = 1; repetition <= report.plannedRepetitions; repetition++) methodExpected.set(repetition, 'missing');
      for (const run of runs) if (run.profileId === profileId && run.method === activeMethod && typeof run.repetition === 'number' && methodExpected.has(run.repetition)) {
        methodExpected.set(run.repetition,
          run.status === 'success' && run.scoreStatus !== 'invalid-or-incomplete-proposal' ? 'success' : 'failed');
      }
      return [...methodExpected].flatMap(([repetition, status]) => {
        if (status === 'success' || history.filter(item => item.caseId === caseId && item.repetition === repetition && item.method === activeMethod).length >= 2) return [];
        return [{ caseId, repetition, method: activeMethod, previousStatus: status }];
      });
    });
  });
}

