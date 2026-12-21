import { useLaboratoryReports } from '../useLaboratoryReports.ts';
import { useScopedArchive } from '../useScopedArchive.ts';
import { type EvaluationPageStep, parseBrowserPage } from '../../domain/browserNavigation.ts';
import type { RadarDomain } from '../../../evaluation/ui/components/EvaluationRadarHome.tsx';
import type { RadarBatteryExecution } from '../../../evaluation/domain/radarBatteryExecution.ts';
import { restoredModelId } from '../../../evaluation/ui/components/ScientificDiagramRadar.tsx';
import type { CampaignFilter } from '../../../evaluation/ui/components/EvaluationCampaigns.tsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getModelEvaluationStage, type ModelEvaluationProgress, type ModelEvaluationRecord,
  type ModelEvaluationResultSnapshot,
} from '../../../evaluation/domain/modelEvaluation.ts';
import type { DiagnosticModelResult } from '../../../correction/ports/aiProvider.ts';
import { selectPilotProfiles } from '../../../evaluation/domain/pilotEvaluationProtocol.ts';
import type { RadarMissingTestRequest } from '../../../evaluation/domain/diagramLabRadarLaunch.ts';
import type { EvaluationStageMode, EvaluationActivity } from '../workspaceTypes.ts';
import { evaluationSelectionKey, readSelectedEvaluationProfileIds } from '../configuration/modelPreferences.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function useEvaluationWorkspace({ modelSettings, workspaceRoute, services }: Pick<WorkspaceBindings, 'modelSettings' | 'workspaceRoute' | 'services'>) {
  const { aiModelProfiles } = modelSettings;
  const { visibility, diagramArchive, setError, interfaceMode } = workspaceRoute;
  const { evaluationService } = services;

  const [diagnosticRuns, setDiagnosticRuns] = useState<DiagnosticModelResult[]>([]);
  const [selectedEvaluationProfileIds, setSelectedEvaluationProfileIds] = useState<string[]>(readSelectedEvaluationProfileIds);
  useEffect(() => {
    try { window.localStorage.setItem(evaluationSelectionKey, JSON.stringify(selectedEvaluationProfileIds)); }
    catch { /* The selection remains usable in this browser session. */ }
  }, [selectedEvaluationProfileIds]);
  const [selectedEvaluationHistoryIds, setSelectedEvaluationHistoryIds] = useState<string[]>([]);
  const [evaluationHistoryStageFilter, setEvaluationHistoryStageFilter] = useState<EvaluationStageMode | 'all'>('all');
  const [evaluationEditorOpen, setEvaluationEditorOpen] = useState(false);
  const [evaluationBiologyScenario, setEvaluationBiologyScenario] = useState<'contracts' | 'repeatability' | 'copies'>('contracts');
  const [dashboardModel, setDashboardModel] = useState(restoredModelId);
  const [campaignFilter, setCampaignFilter] = useState<CampaignFilter>({});
  const [reportId, setReportId] = useState<string>();
  const biologyCampaign = useRef<string | undefined>(undefined);
  function selectDashboardModel(id: string) {
    const profile = aiModelProfiles.find(p => p.id === id) ??
      aiModelProfiles.find(p => p.configuration.analysisModel === id) ??
      aiModelProfiles.find(p => p.configuration.visionModel === id);
    const selection = profile?.id ?? id;
    setDashboardModel(selection);
    setSelectedEvaluationProfileIds(profile ? [profile.id] : []);
    try { localStorage.setItem('companion:scientific-lab-radar-model:v1', selection); } catch { /* Session selection remains available. */ }
  }
  function showCampaigns(filter: CampaignFilter) {
    setCampaignFilter(filter);
    setEvaluationWorkspaceStep('campaigns');
  }
  const [biologyRadarOpen, setBiologyRadarOpen] = useState(
    () => { const page = parseBrowserPage(window.location.hash); return page?.kind === 'evaluation' && page.view === 'biology-radar'; });
  const [evaluationJourney, setEvaluationJourney] = useState<'custom' | 'diagrams' | 'biology'>(() => {
    const page = parseBrowserPage(window.location.hash);
    if (page?.kind === 'evaluation') return page.journey;
    try { const saved = localStorage.getItem('companion:evaluation-test-family'); return saved === 'biology' || saved === 'custom' ? saved : 'diagrams'; } catch { return 'diagrams'; }
  });
  const [diagramLabView, setDiagramLabView] = useState<'protocols' | 'history' | 'radar'>(() => {
    const page = parseBrowserPage(window.location.hash);
    return page?.kind === 'evaluation' && page.view !== 'biology-radar' ? page.view : 'protocols';
  });
  const [radarAutoRequest, setRadarAutoRequest] = useState<RadarMissingTestRequest | null>(null);
  const radarAutoSequence = useRef(0);
  const [radarAutoBusy, setRadarAutoBusy] = useState(false);
  const [radarBattery, setRadarBattery] = useState<RadarBatteryExecution | null>(null);
  const radarBatteryRef = useRef<RadarBatteryExecution | null>(null);
  const scienceMethodQueue = useRef<{ remaining: Array<Omit<RadarMissingTestRequest, 'id'>>; total: number; failures: number } | null>(null);
  const biologyMethodBatchRunning = useRef(false);
  const methodBatchStopped = useRef(false);
  const [methodBatchProgress, setMethodBatchProgress] = useState<{
    domain: RadarDomain; current: number; total: number; label: string;
  } | null>(null);
  const [methodBatchReturnLab, setMethodBatchReturnLab] = useState<RadarDomain | null>(null);
  const [requestedEvaluationStep, setEvaluationWorkspaceStep] = useState<EvaluationPageStep>(
    () => { const page = parseBrowserPage(window.location.hash); return page?.kind === 'evaluation' ? page.step : 'dashboard'; });
  const laboratoryHomeStep: EvaluationPageStep = visibility.radar ? 'dashboard' : 'campaigns';
  const evaluationWorkspaceStep = requestedEvaluationStep === 'dashboard' ? laboratoryHomeStep : requestedEvaluationStep;
  // Reopen the comparison once after a batch, not on every future dashboard visit.
  useEffect(() => {
    if (requestedEvaluationStep === 'dashboard' && methodBatchReturnLab) setMethodBatchReturnLab(null);
  }, [requestedEvaluationStep, methodBatchReturnLab]);
  const radarOpen = evaluationWorkspaceStep === 'configuration' && (evaluationJourney === 'biology' ? biologyRadarOpen : evaluationJourney === 'diagrams' && diagramLabView === 'radar');

  const dashboardOpen = radarOpen || evaluationWorkspaceStep === 'dashboard';
  const campaignsOpen = evaluationWorkspaceStep === 'campaigns' || evaluationWorkspaceStep === 'history' ||
    (evaluationWorkspaceStep === 'configuration' && evaluationJourney === 'diagrams' && diagramLabView === 'history');

  function openCandidateRadar(kind: 'diagrams' | 'biology') {
    if (!visibility.radar) return;
    setEvaluationWorkspaceStep('configuration');
    setEvaluationJourney(kind);
    setBiologyRadarOpen(kind === 'biology');
    setDiagramLabView(kind === 'diagrams' ? 'radar' : 'protocols');
  }

  const [evaluationActivity, setEvaluationActivity] = useState<EvaluationActivity | null>(null);
  const [evaluationJumpTarget, setEvaluationJumpTarget] = useState<string | null>(null);
  const [evaluationStageMode, setEvaluationStageMode] = useState<EvaluationStageMode>('integrated');
  const [evaluationVisualDirect, setEvaluationVisualDirect] = useState(false);
  const reports = useLaboratoryReports(diagramArchive);
  const {
    pilotImages, pilotBusy, setPilotBusy, pilotUploadingCase,
    pilotCurrentCase, pilotMessage, pilotMessageRef,
    setPilotMessage, diagramProtocolProgress, setDiagramProtocolProgress, diagramProtocolReport,
    setDiagramProtocolReport, diagramFixtureReport, setDiagramFixtureReport,
    diagramSensitivityReport, setDiagramSensitivityReport, diagramBlindGraphReport,
    setDiagramBlindGraphReport, diagramHistoryRevision, diagramHistoryError,
    setDiagramHistoryError, radarTrial,
    blindGraphAbortRef, pilotStopRef,
  } = reports;
  const pilotMemoryErrorRef = useRef<string | null>(null);
  const [modelEvaluationResults, setModelEvaluationResults] = useState<ModelEvaluationResultSnapshot[]>([]);
  const [sessionEvaluations, setSessionEvaluations] = useState<ModelEvaluationRecord[]>([]);
  const sessionOnlyEvaluationIds = useMemo(() => sessionEvaluations.map(record => record.id), [sessionEvaluations]);
  const loadEvaluationHistory = useCallback(() => evaluationService.listSummaries?.() ?? evaluationService.list(), [evaluationService]);
  const evaluationHistoryError = useCallback(() => setError('Impossible de lire l’historique local des évaluations.'), [setError]);
  const { rows: durableEvaluations, update: updateEvaluationHistory } = useScopedArchive(
    interfaceMode !== 'teacher' || pilotBusy || evaluationActivity?.status === 'running',
    loadEvaluationHistory, evaluationHistoryError);
  const savedModelEvaluations = useMemo(() => [...sessionEvaluations,
    ...durableEvaluations.filter(record => !sessionOnlyEvaluationIds.includes(record.id))]
    .sort((left, right) => right.completedAt.localeCompare(left.completedAt)),
    [durableEvaluations, sessionEvaluations, sessionOnlyEvaluationIds]);
  const [suggestedEvaluationComparisonIds, setSuggestedEvaluationComparisonIds] = useState<string[] | null>(null);
  const [evaluationProgress, setEvaluationProgress] = useState<ModelEvaluationProgress | null>(null);
  const [evaluationCriterion, setEvaluationCriterion] = useState('');
  const [evaluationStage, setEvaluationStage] = useState<'idle' | 'preparing' | 'reading' | 'grading' | 'parsing' | 'saving' | 'completed'>('idle');
  const [evaluationArchiveStatus, setEvaluationArchiveStatus] = useState<'idle' | 'saving' | 'saved' | 'without-images' | 'failed'>('idle');
  const [evaluationArchiveError, setEvaluationArchiveError] = useState('');
  const [pendingEvaluationArchive, setPendingEvaluationArchive] = useState<ModelEvaluationRecord | null>(null);
  const selectedEvaluationProfiles = selectPilotProfiles(aiModelProfiles, selectedEvaluationProfileIds);
  const visibleEvaluationHistoryRecords = savedModelEvaluations.filter((record) => evaluationHistoryStageFilter === 'all' || getModelEvaluationStage(record) === evaluationHistoryStageFilter);
  const selectedEvaluationHistoryRecords = visibleEvaluationHistoryRecords.filter((record) => selectedEvaluationHistoryIds.includes(record.id));
  const historyOpenGeneration = useRef(0);
  useEffect(() => { historyOpenGeneration.current++; }, [interfaceMode, evaluationWorkspaceStep]);
  const evaluationCancelledRef = useRef(false);
  const evaluationAbortController = useRef<AbortController | null>(null);

  return {
    setDiagramHistoryError, evaluationWorkspaceStep, diagramHistoryRevision, evaluationJumpTarget,
    evaluationJourney, setEvaluationJumpTarget, evaluationBiologyScenario, savedModelEvaluations,
    setSelectedEvaluationProfileIds, setEvaluationEditorOpen, pilotBusy, diagnosticRuns, setDiagnosticRuns,
    historyOpenGeneration, setModelEvaluationResults, setEvaluationStageMode, setEvaluationWorkspaceStep,
    setSuggestedEvaluationComparisonIds, setEvaluationArchiveStatus, sessionOnlyEvaluationIds,
    setPendingEvaluationArchive, setEvaluationArchiveError, updateEvaluationHistory, setSessionEvaluations,
    biologyCampaign, evaluationStageMode, radarTrial, evaluationVisualDirect, selectedEvaluationProfileIds,
    evaluationCancelledRef, evaluationAbortController, setEvaluationProgress, setEvaluationStage,
    setPilotMessage, pilotMemoryErrorRef, pilotStopRef, setEvaluationCriterion, setEvaluationActivity,
    setDiagramProtocolProgress, radarBatteryRef, setEvaluationJourney, setBiologyRadarOpen,
    setEvaluationBiologyScenario, pilotMessageRef, setReportId, setDiagramLabView, showCampaigns,
    evaluationActivity, reports, setEvaluationVisualDirect, methodBatchStopped, scienceMethodQueue,
    setMethodBatchProgress, blindGraphAbortRef, radarAutoBusy, setRadarBattery, setRadarAutoRequest,
    radarAutoSequence, biologyMethodBatchRunning, setMethodBatchReturnLab, biologyRadarOpen, diagramLabView,
    radarAutoRequest, laboratoryHomeStep, setDashboardModel, diagramFixtureReport, diagramProtocolReport,
    diagramSensitivityReport, diagramBlindGraphReport, dashboardOpen, modelEvaluationResults, campaignsOpen,
    diagramProtocolProgress, pilotMessage, evaluationProgress, evaluationCriterion, radarBattery,
    selectedEvaluationProfiles, methodBatchProgress, setPilotBusy, setDiagramProtocolReport,
    setDiagramFixtureReport, setDiagramSensitivityReport, setDiagramBlindGraphReport, setRadarAutoBusy,
    openCandidateRadar, pilotUploadingCase, pilotCurrentCase, pilotImages, dashboardModel,
    selectDashboardModel, methodBatchReturnLab, campaignFilter, setSelectedEvaluationHistoryIds,
    setEvaluationHistoryStageFilter, diagramHistoryError, reportId, evaluationArchiveStatus,
    evaluationArchiveError, pendingEvaluationArchive, suggestedEvaluationComparisonIds, evaluationStage,
    evaluationHistoryStageFilter, visibleEvaluationHistoryRecords, selectedEvaluationHistoryIds,
    selectedEvaluationHistoryRecords, evaluationEditorOpen,
  };
}
