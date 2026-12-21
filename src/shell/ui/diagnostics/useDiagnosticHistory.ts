import { useMemo, useState } from 'react';
import type { DiagnosticModelResult } from '../../../correction/ports/aiProvider.ts';
import { toModelEvaluationObservabilityTraces, type ObservabilityTrace } from '../../domain/observability.ts';
import { type TimingRecord, timingHistoryLimit } from './diagnosticTimings.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function useDiagnosticHistory({ correctionProgress, evaluationWorkspace }: Pick<WorkspaceBindings, 'correctionProgress' | 'evaluationWorkspace'>) {
  const { timingHistory, setTimingHistory } = correctionProgress;
  const { savedModelEvaluations } = evaluationWorkspace;

  const observabilityRecords = useMemo(() => [...timingHistory, ...toModelEvaluationObservabilityTraces(savedModelEvaluations)].sort((left, right) => right.completedAt.localeCompare(left.completedAt)).slice(0, timingHistoryLimit), [timingHistory, savedModelEvaluations]);
  function retainDiagramObservability(traces: ObservabilityTrace[]) {
    if (!traces.length) return;
    // Only the image-redacted request and response traces are stored locally.
    // The laboratory's original photos remain excluded from model-evaluation archives.
    setTimingHistory((current) => [
      ...traces.map((trace): TimingRecord => ({
        ...trace,
        source: 'scientific-diagram',
        thinking: false,
        correctionMode: 'integrated',
        criterionScores: [],
        diagnosticRuns: (trace.diagnosticRuns ?? []) as DiagnosticModelResult[],
      })),
      ...current,
    ].slice(0, timingHistoryLimit));
  }
  const [currentTimingRecordId, setCurrentTimingRecordId] = useState<string | null>(null);
  const [referenceScoreInputs, setReferenceScoreInputs] = useState<Record<string, string>>({});
  const [referenceMessage, setReferenceMessage] = useState('');
  const [selectedComparisonIds, setSelectedComparisonIds] = useState<string[]>([]);
  const [streamedOutput, setStreamedOutput] = useState('');

  return {
    setCurrentTimingRecordId, setReferenceScoreInputs, setReferenceMessage, setStreamedOutput,
    retainDiagramObservability, currentTimingRecordId, referenceScoreInputs, observabilityRecords,
    streamedOutput, referenceMessage, setSelectedComparisonIds, selectedComparisonIds,
  };
}
