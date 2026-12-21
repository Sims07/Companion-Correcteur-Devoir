import { useSavedDiagramEvaluation } from '../../../evaluation/ui/components/SavedDiagramEvaluation.tsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CriterionAnalysisUpdate } from '../../../correction/ports/aiProvider.ts';
import type { TeacherAnnotationReviewCandidate, TeacherAnnotationReviewDecision } from '../../../correction/domain/teacherAnnotations.ts';
import { estimateRemainingCorrectionSeconds } from '../../../correction/domain/correctionTimeEstimate.ts';
import { type TimingRecord, timingHistoryKey, readTimingHistory } from '../diagnostics/diagnosticTimings.ts';
import { useLaboratoryInput } from '../laboratory/useLaboratoryInput.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function useCorrectionProgress({ workspaceRoute, services, modelSettings, copyPages, teacherWorkspace }: Pick<WorkspaceBindings,
  'workspaceRoute' | 'services' | 'modelSettings' | 'copyPages' | 'teacherWorkspace'
>) {
  const { inLaboratory } = workspaceRoute;
  const { service, diagramAnalysisService, experimentalLab, evaluationService } = services;
  const { visionModel, analysisModel } = modelSettings;
  const { images, correctionMode, subjectImages, subjectTranscription } = copyPages;
  const { rubric } = teacherWorkspace;

  const activeCorrectionAbortController = useRef<AbortController | null>(null);
  const [teacherAnnotations, setTeacherAnnotations] = useLaboratoryInput(inLaboratory, '', '');
  const [pendingTeacherAnnotationReview, setPendingTeacherAnnotationReview] = useState<TeacherAnnotationReviewCandidate[]>([]);
  const [teacherAnnotationReviewDecisions, setTeacherAnnotationReviewDecisions] = useState<Record<string, boolean>>({});
  const teacherAnnotationReviewResolver = useRef<((decisions: TeacherAnnotationReviewDecision[]) => void) | null>(null);
  const [otherBusy, setBusy] = useState(false);
  const [benchmarkRunning, setBenchmarkRunning] = useState(false);
  const savedDiagramTask = useSavedDiagramEvaluation(service, diagramAnalysisService, experimentalLab);
  const busy = otherBusy || benchmarkRunning || savedDiagramTask.running;
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isStoppingOperation, setIsStoppingOperation] = useState(false);
  const stoppingOperationRef = useRef(false);
  const [analysisStage, setAnalysisStage] = useState<'checking' | 'reading' | 'grading'>('checking');
  const [activeAiWave, setActiveAiWave] = useState<{ number: number; count: number }>();
  const [criterionProgressMessage, setCriterionProgressMessage] = useState('');
  const [pageProgress, setPageProgress] = useState<Record<number, 'started' | 'completed' | 'doubtful'>>({});
  const [criterionProgressPosition, setCriterionProgressPosition] = useState<{ index: number; total: number } | null>(null);
  const [lastModelLoadDurationMs, setLastModelLoadDurationMs] = useState<number | null>(null);
  const [modelResponseStarted, setModelResponseStarted] = useState(false);
  const initialDocumentTitle = useRef(document.title);
  const [criterionStatuses, setCriterionStatuses] = useState<Record<string, CriterionAnalysisUpdate['status']>>({});
  const [activeCriterionId, setActiveCriterionId] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [readingElapsedMs, setReadingElapsedMs] = useState<number | null>(null);
  const [analysisElapsedMs, setAnalysisElapsedMs] = useState<number | null>(null);
  const [timingHistory, setTimingHistory] = useState<TimingRecord[]>(readTimingHistory);
  const diagnosticHistoryReady = useRef(false);
  const completedPageCount = Object.values(pageProgress).filter((status) => status === 'completed' || status === 'doubtful').length;
  const completedCriterionCount = Object.values(criterionStatuses).filter((status) => status === 'completed').length;
  const estimatedRemainingSeconds = useMemo(() => estimateRemainingCorrectionSeconds(timingHistory, {
    visionModel,
    analysisModel,
    pageCount: images.length + (correctionMode === 'separate' ? subjectImages.length : 0),
    completedPages: completedPageCount + (correctionMode === 'separate' && subjectTranscription ? subjectImages.length : 0),
    criterionCount: criterionProgressPosition?.total ?? rubric.criteria.length,
    completedCriteria: completedCriterionCount,
    elapsedSeconds,
    correctionMode,
  }), [timingHistory, visionModel, analysisModel, images.length, correctionMode, subjectImages.length, completedPageCount, subjectTranscription, rubric.criteria.length, completedCriterionCount, criterionProgressPosition?.total, elapsedSeconds]);
  useEffect(() => {
    let active = true;
    void evaluationService.listDiagnosticHistory().then((records) => records as TimingRecord[]).then(async (stored) => {
      if (!active) return;
      const history = stored.length > 0 ? stored : readTimingHistory();
      if (stored.length === 0 && history.length > 0) await evaluationService.saveDiagnosticHistory(history);
      if (!active) return;
      setTimingHistory(history);
      try { window.localStorage.removeItem(timingHistoryKey); } catch { /* IndexedDB remains the source of truth after migration. */ }
      diagnosticHistoryReady.current = true;
    }).catch(() => {
      if (active) diagnosticHistoryReady.current = true;
    });
    return () => { active = false; };
  }, [evaluationService]);
  useEffect(() => {
    if (!diagnosticHistoryReady.current) return;
    void evaluationService.saveDiagnosticHistory(timingHistory).catch(() => { /* Keep the current session usable if IndexedDB is unavailable. */ });
  }, [timingHistory, evaluationService]);

  useEffect(() => {
    if (!isAnalyzing) return;
    const startedAt = Date.now();
    setElapsedSeconds(0);
    const timer = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isAnalyzing]);

  return {
    timingHistory, setTimingHistory, criterionStatuses, isAnalyzing, analysisStage, initialDocumentTitle,
    teacherAnnotations, setTeacherAnnotations, busy, pendingTeacherAnnotationReview,
    teacherAnnotationReviewDecisions, teacherAnnotationReviewResolver, setPendingTeacherAnnotationReview,
    setTeacherAnnotationReviewDecisions, setBusy, activeCorrectionAbortController, setIsAnalyzing,
    setReadingElapsedMs, setAnalysisElapsedMs, setAnalysisStage, setCriterionProgressMessage,
    setModelResponseStarted, setPageProgress, setCriterionProgressPosition, setLastModelLoadDurationMs,
    setCriterionStatuses, setActiveCriterionId, setActiveAiWave, stoppingOperationRef, setIsStoppingOperation,
    isStoppingOperation, elapsedSeconds, savedDiagramTask, setBenchmarkRunning, estimatedRemainingSeconds,
    pageProgress, criterionProgressPosition, activeCriterionId, modelResponseStarted, lastModelLoadDurationMs,
    activeAiWave, criterionProgressMessage, readingElapsedMs, analysisElapsedMs,
  };
}
