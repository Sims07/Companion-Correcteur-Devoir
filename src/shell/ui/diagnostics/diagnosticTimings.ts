import { describeExecution } from '../../../correction/domain/operationalConfiguration.ts';
import { parseGradingProposal, type GradingProposal } from '../../../correction/domain/grading.ts';
import type { Rubric } from '../../../correction/domain/rubric.ts';
import type { DiagnosticModelResult, DiagnosticStrategy } from '../../../correction/ports/aiProvider.ts';
import type { ReferenceCriterionScore } from '../../../evaluation/domain/diagnosticReference.ts';
import type { CorrectionMethod } from '../../../shared/domain/correctionMethod.ts';
import type { ReviewTraceMetrics } from '../../../correction/domain/reviewMetrics.ts';
import type { DiagnosticCriterionScore } from '../workspaceTypes.ts';

export type TimingRecord = {
  id: string;
  completedAt: string;
  visionModel: string;
  analysisModel: string;
  thinking: boolean;
  correctionMode: 'integrated' | 'separate';
  execution?: ReturnType<typeof describeExecution>;
  /** Captured strategy; older histories without it are excluded from benchmark statistics. */
  correctionMethod?: CorrectionMethod;
  pageCount: number;
  readingSeconds: number | null;
  analysisSeconds: number | null;
  totalSeconds: number;
  outcome: 'success' | 'error';
  source?: 'rubric-import' | 'scientific-diagram';
  modelScore: number | null;
  criterionScores: DiagnosticCriterionScore[];
  criterionCount?: number;
  assignmentId?: string;
  assignmentTitle?: string;
  rubricSnapshot?: Rubric;
  diagnosticStrategy?: DiagnosticStrategy;
  diagnosticRuns?: DiagnosticModelResult[];
  evaluationProfileName?: string;
  executionError?: string;
  reviewMetrics?: ReviewTraceMetrics;
  referenceScores?: ReferenceCriterionScore[];
};

export const timingHistoryKey = 'companion-correcteur:timing-history:v1';

export const timingHistoryLimit = 100;

export type DiagnosticUsageGroup = {
  model: string;
  stage: 'reading' | 'analysis' | 'arbitration';
  calls: number;
  measuredCalls: number;
  elapsedMs: number;
  providerDurationMs: number | null;
  promptTokens: number;
  generatedTokens: number;
  totalTokens: number;
  generationMs: number;
  loadMs: number;
};

export function groupDiagnosticUsage(runs: DiagnosticModelResult[] = []): DiagnosticUsageGroup[] {
  const groups = new Map<string, DiagnosticUsageGroup>();
  for (const run of runs) {
    const stage = run.stage ?? (run.kind === 'vision' ? 'reading' : run.kind === 'arbitrator' ? 'arbitration' : 'analysis');
    const key = `${stage}::${run.model}`;
    const group = groups.get(key) ?? {
      model: run.model, stage, calls: 0, measuredCalls: 0, elapsedMs: 0, providerDurationMs: 0,
      promptTokens: 0, generatedTokens: 0, totalTokens: 0, generationMs: 0, loadMs: 0,
    };
    group.calls += run.requestCount ?? 1;
    group.elapsedMs += run.elapsedMs;
    group.providerDurationMs = group.providerDurationMs === null || run.providerDurationMs === undefined || !Number.isFinite(run.providerDurationMs) || (run.requestCount ?? 1) !== 1
      ? null : group.providerDurationMs + run.providerDurationMs;
    if (run.promptTokens !== undefined || run.generatedTokens !== undefined) group.measuredCalls += run.requestCount ?? 1;
    group.promptTokens += run.promptTokens ?? 0;
    group.generatedTokens += run.generatedTokens ?? 0;
    group.totalTokens += run.totalTokens ?? 0;
    group.generationMs += run.generationMs ?? 0;
    group.loadMs += run.loadMs ?? 0;
    groups.set(key, group);
  }
  return [...groups.values()];
}

export function formatModelTime(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? formatElapsed(Math.round(value / 1000)) : 'Non mesuré';
}

export function formatTokenCount(value: number | undefined): string {
  return value === undefined ? 'Non fourni' : new Intl.NumberFormat('fr-FR').format(value);
}

export function diagnosticStageLabel(stage: DiagnosticUsageGroup['stage']): string {
  return stage === 'reading' ? 'Lecture / transcription' : stage === 'arbitration' ? 'Arbitrage' : 'Analyse';
}

export function readTimingHistory(): TimingRecord[] {
  try {
    const saved = window.localStorage.getItem(timingHistoryKey);
    if (!saved) return [];
    const parsed: unknown = JSON.parse(saved);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is TimingRecord =>
      typeof item === 'object' && item !== null &&
      typeof item.id === 'string' && typeof item.completedAt === 'string' &&
      typeof item.visionModel === 'string' && typeof item.analysisModel === 'string' &&
      typeof item.totalSeconds === 'number' &&
      (item.readingSeconds === null || typeof item.readingSeconds === 'number') &&
      (item.analysisSeconds === null || typeof item.analysisSeconds === 'number') &&
      (item.outcome === 'success' || item.outcome === 'error')
    ).map((item) => ({ ...item, modelScore: typeof item.modelScore === 'number' ? item.modelScore : null, criterionScores: Array.isArray(item.criterionScores) ? item.criterionScores.filter((criterion): criterion is DiagnosticCriterionScore => typeof criterion?.criterionId === 'string' && typeof criterion.title === 'string' && typeof criterion.points === 'number' && typeof criterion.maxPoints === 'number') : [] })).slice(0, timingHistoryLimit);
  } catch {
    return [];
  }
}

export function formatElapsed(seconds: number): string {
  const minutes = Math.floor(seconds / 60).toString().padStart(2, '0');
  const remainingSeconds = (seconds % 60).toString().padStart(2, '0');
  return `${minutes}:${remainingSeconds}`;
}

export function safeDiagnosticProposal(raw: string, rubric: Rubric): GradingProposal | null {
  try { return parseGradingProposal(raw, rubric); } catch { return null; }
}
