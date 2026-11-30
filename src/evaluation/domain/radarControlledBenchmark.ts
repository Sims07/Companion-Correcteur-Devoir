import { decisionHybridDiagramMethod } from '../../correction/api/index.ts';
import type { DiagramLabArchiveEntry } from './diagramLabHistory.ts';
import type { RadarMissingTestRequest } from './diagramLabRadarLaunch.ts';
import type { RadarWeights } from './diagramLabRadar.ts';
import { trialSteps } from './radarTimeline.ts';

export const CONTROLLED_DIAGRAM_CONCURRENCY = 4;
export const controlledDiagramMethods = ['direct-image-batch', decisionHybridDiagramMethod] as const;

export function planControlledDiagramBenchmark(profile: { id: string; name: string; model: string },
  weights: RadarWeights, comparisonId: string, compareFacts = false): Array<Omit<RadarMissingTestRequest, 'id'>> {
  const arms = compareFacts ? [
    { method: 'direct-image-batch' as const },
    { method: 'direct-image-batch' as const, diagramFacts: 'first-pass' as const },
    { method: 'direct-image-batch' as const, diagramFacts: 'targeted-review' as const },
  ] : controlledDiagramMethods.map(method => ({ method, diagramFacts: undefined }));
  return arms.map(({ method, diagramFacts: facts }) => ({
    axis: 'graphics', profileId: profile.id, profileName: profile.name, modelId: profile.model,
    steps: trialSteps(method, true).filter(step => step.protocol === 'reference'),
    trial: { id: comparisonId + ':' + (facts ?? method), method, weights, comparisonId, ...(facts ? { diagramFacts: facts } : {}) },
  }));
}

function mean(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function summarize(samples: Sample[]) {
  const deltas = samples.flatMap(({ delta }) => delta === null ? [] : [delta]);
  const times = samples.flatMap(({ durationMs }) => durationMs === null ? [] : [durationMs]).sort((a, b) => a - b);
  const middle = Math.floor(times.length / 2);
  const medianMs = times.length ? (times[middle]! + times[Math.floor((times.length - 1) / 2)]!) / 2 : null;
  return {
    attempts: samples.length,
    failed: samples.filter(sample => sample.status === 'failed').length,
    cancelled: samples.filter(sample => sample.status === 'cancelled').length,
    completeGrades: deltas.length,
    meanAbsoluteError: mean(deltas.map(Math.abs)),
    meanBias: mean(deltas),
    timedGrades: times.length,
    medianMs,
    p95Ms: times[Math.ceil(times.length * .95) - 1] ?? null,
    expectedPartial: samples.reduce((n, sample) => n + sample.expectedPartial, 0),
    correctPartial: samples.reduce((n, sample) => n + sample.correctPartial, 0),
    teacherReviewRuns: samples.filter(sample => sample.review).length,
    factReviewCalls: samples.reduce((n, sample) => n + sample.factReviewCalls, 0),
  };
}

interface Sample {
  caseId: string;
  status: string;
  delta: number | null;
  durationMs: number | null;
  expectedPartial: number;
  correctPartial: number;
  review: boolean;
  factReviewCalls: number;
}

/** Preserve campaign and method boundaries, including imported reports with unknown settings. */
export function buildDiagramBenchmarkRows(entries: readonly DiagramLabArchiveEntry[]) {
  return entries.flatMap(entry => {
    const report = entry.report;
    if (report.format !== 'companion-scientific-diagram-fixture-report') return [];
    const groups = new Map<string, { model: string; profileId: string; profileName: string; method: string;
      execution: NonNullable<typeof report.cases[number]['experiments'][number]['execution']> | null;
      settings: NonNullable<typeof report.cases[number]['experiments'][number]['benchmarkSettings']> | null;
      samples: Sample[] }>();
    for (const testCase of report.cases) for (const run of testCase.experiments) {
      const { model, profileId, profileName, method, execution, benchmarkSettings } = run;
      const key = JSON.stringify([model, profileId, method, execution ?? null, benchmarkSettings ?? null]);
      const group = groups.get(key) ?? { model, profileId, profileName, method, execution: execution ?? null,
        settings: benchmarkSettings ?? null, samples: [] };
      const scored = run.status === 'success' && Number.isFinite(run.score) && Number.isFinite(testCase.referenceScore);
      const partialKeys = run.status === 'success' ? Object.entries(testCase.gold ?? {}).filter(([, choice]) => choice === 'partial').map(([key]) => key) : [];
      const observations = Array.isArray(run.observations) ? run.observations : [];
      group.samples.push({
        caseId: testCase.caseId, status: run.status,
        delta: scored ? run.score! - testCase.referenceScore : null,
        durationMs: scored && Number.isFinite(run.clientDurationMs) && run.clientDurationMs! >= 0 ? run.clientDurationMs! : null,
        expectedPartial: partialKeys.length,
        correctPartial: partialKeys.filter(key => observations.some(item => item.key === key && item.choice === 'partial')).length,
        factReviewCalls: run.diagnostics?.factReviewCalls ?? 0,
        review: run.status === 'success' && (run.scoreStatus === 'teacher-review-required' || observations.some(item => item.teacherReviewRequested)),
      });
      groups.set(key, group);
    }
    return [...groups.entries()].map(([key, { samples, ...group }]) => ({
      id: JSON.stringify([entry.id, key]), campaignId: entry.id, comparisonId: entry.trial?.comparisonId ?? null,
      diagramFacts: entry.trial?.diagramFacts ?? null, date: entry.createdAt, state: entry.state, protocol: entry.protocol, protocolId: report.protocolId,
      protocolVersion: report.version, revision: entry.revision ?? null, ...group,
      ...summarize(samples),
      cases: [...new Set(samples.map(sample => sample.caseId))].map(caseId => ({
        caseId, ...summarize(samples.filter(sample => sample.caseId === caseId)),
      })),
    }));
  });
}
