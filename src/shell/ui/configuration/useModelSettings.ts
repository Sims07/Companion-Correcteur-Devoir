import type { CriterionLevel, DiagramGranularity } from '../../../shared/domain/criterionConcurrency.ts';
import { useState } from 'react';
import type { DiagnosticStrategy, DiscoveredModel } from '../../../correction/ports/aiProvider.ts';
import {
  aiModelRoles, correctionModelFor, type AiModelConfiguration, type AiModelProfile,
  type AnalysisReasoningEffort,
} from '../../../shared/domain/aiModelProfiles.ts';
import type { CorrectionMethod } from '../../../shared/domain/correctionMethod.ts';
import type { StatusTone } from '../../../shared/ui/design-system/index.ts';
import { readAiModelConfiguration, readAiModelProfiles } from './modelPreferences.ts';

export function useModelSettings() {

  const [initialSettings] = useState(readAiModelConfiguration);
  const [endpoint, setEndpoint] = useState(() => initialSettings.endpoint);
  const [apiCompatible, setApiCompatible] = useState(() => initialSettings.apiCompatible);
  const [apiKey, setApiKey] = useState(() => initialSettings.apiKey);
  const [visionModel, setVisionModel] = useState(() => initialSettings.visionModel);
  const [transcriptionTokenLimit, setTranscriptionTokenLimit] = useState(() => initialSettings.transcriptionTokenLimit);
  const [transcriptionPromptMode, setTranscriptionPromptMode] = useState<'auto' | 'ocr' | 'general'>(() => initialSettings.transcriptionPromptMode);
  const [transcriptionRepeatPenalty, setTranscriptionRepeatPenalty] = useState(() => initialSettings.transcriptionRepeatPenalty);
  const [transcriptionPenaltyParameter, setTranscriptionPenaltyParameter] = useState<'none' | 'frequency_penalty' | 'repeat_penalty'>(() => initialSettings.transcriptionPenaltyParameter);
  const [transcriptionFrequencyPenalty, setTranscriptionFrequencyPenalty] = useState(() => initialSettings.transcriptionFrequencyPenalty);
  const [generativeModel, setGenerativeModel] = useState(() => aiModelRoles(initialSettings).generativeModel);
  const [decisionModel, setDecisionModel] = useState(() => aiModelRoles(initialSettings).decisionModel);
  const [correctionMethod, setCorrectionMethod] = useState<CorrectionMethod>(() => initialSettings.correctionMethod);
  const analysisModel = correctionModelFor(correctionMethod, { generativeModel, decisionModel });
  const [secondAnalysisModel, setSecondAnalysisModel] = useState(() => initialSettings.secondAnalysisModel);
  const [arbitratorModel, setArbitratorModel] = useState(() => initialSettings.arbitratorModel);
  const [diagnosticStrategy, setDiagnosticStrategy] = useState<DiagnosticStrategy>(() => initialSettings.diagnosticStrategy);
  const [analysisThinking, setAnalysisThinking] = useState(() => initialSettings.analysisThinking);
  const [analysisReasoningEffort, setAnalysisReasoningEffort] = useState<AnalysisReasoningEffort>(() => initialSettings.analysisReasoningEffort ?? 'medium');
  const [omitReasoningParameter, setOmitReasoningParameter] = useState(() => initialSettings.omitReasoningParameter === true);
  const [contextLength, setContextLength] = useState<number | undefined>(() => initialSettings.contextLength);
  const [hybridVisualChoice, setHybridVisualChoice] = useState(() => initialSettings.hybridVisualChoice === true);
  const [hybridVisualLogprobs, setHybridVisualLogprobs] = useState(() => initialSettings.hybridVisualLogprobs === true);
  const [smartZoom, setSmartZoom] = useState(() => initialSettings.smartZoom === true);
  const [smartZoomCopyBudget, setSmartZoomCopyBudget] = useState(() => initialSettings.smartZoomCopyBudget);
  const [inspectionConcurrency, setInspectionConcurrency] = useState(() => initialSettings.inspectionConcurrency);
  const [smartZoomRejections, setSmartZoomRejections] = useState(() => initialSettings.smartZoomRejections);
  const [smartZoomBudget, setSmartZoomBudget] = useState(() => initialSettings.smartZoomBudget);
  const [gradingOutputTokens, setGradingOutputTokens] = useState(() => initialSettings.gradingOutputTokens);
  const [analysisTemperature, setAnalysisTemperature] = useState(() => initialSettings.analysisTemperature);
  const [analysisTopP, setAnalysisTopP] = useState(() => initialSettings.analysisTopP);
  const [analysisTopK, setAnalysisTopK] = useState(() => initialSettings.analysisTopK);
  const [criterionConcurrency, setCriterionConcurrency] = useState<CriterionLevel | 'auto'>(() => initialSettings.criterionConcurrency ?? 1);
  const [diagramGranularity, setDiagramGranularity] = useState<DiagramGranularity>(() => initialSettings.diagramGranularity ?? 'auto');
  const [detailedJustifications, setDetailedJustifications] = useState(() => initialSettings.detailedJustifications === true);
  const [verifiedSharedContext, setVerifiedSharedContext] = useState<Pick<AiModelConfiguration, 'endpoint' | 'apiKey' | 'analysisModel'>>();
  const [callScheduling, setCallScheduling] = useState<AiModelConfiguration['callScheduling']>(() => initialSettings.callScheduling);
  const [sharedResponsesCorrection, setSharedResponsesCorrection] = useState(() => initialSettings.sharedResponsesCorrection === true);
  const [sharedResponsesLab, setSharedResponsesLab] = useState(() => initialSettings.sharedResponsesLab === true);
  const [multimodalPrefixMode, setMultimodalPrefixMode] = useState(() => initialSettings.multimodalPrefixMode);
  const diagnosticThinking = { callScheduling, sharedResponsesCorrection, detailedJustifications, multimodalPrefixMode, diagramGranularity, criterionConcurrency, hybridVisualLogprobs, hybridVisualChoice, gradingOutputTokens, omitReasoningParameter, contextLength, smartZoom, smartZoomBudget, inspectionConcurrency, smartZoomRejections, smartZoomCopyBudget, thinking: analysisThinking, analysisTemperature, analysisTopP, analysisTopK, ...(apiCompatible && analysisThinking ? { thinkingLevel: analysisReasoningEffort } : {}) };
  const [criterionByCriterion, setCriterionByCriterion] = useState(() => initialSettings.criterionByCriterion);
  const [aiModelProfiles, setAiModelProfiles] = useState<AiModelProfile[]>(readAiModelProfiles);
  const [aiModelProfileName, setAiModelProfileName] = useState('');
  const [selectedAiModelProfileId, setSelectedAiModelProfileId] = useState('');
  const [aiModelProfileMessage, setAiModelProfileMessage] = useState('');
  const [aiModelProfileTone, setAiModelProfileTone] = useState<StatusTone>('info');
  const [pendingAiProfileRemoval, setPendingAiProfileRemoval] = useState<AiModelProfile | null>(null);
  const [managingAiProfiles, setManagingAiProfiles] = useState(false);
  const [managingEvaluationProfiles, setManagingEvaluationProfiles] = useState(false);

  const [detectedModels, setDetectedModels] = useState<DiscoveredModel[]>([]);
  const availableModels = detectedModels.map(model => model.name);

  return {
    visionModel, analysisModel, setGenerativeModel, generativeModel, setVisionModel, correctionMethod,
    setDecisionModel, aiModelProfiles, setDetectedModels, setEndpoint, endpoint, apiCompatible,
    analysisThinking, setOmitReasoningParameter, setApiCompatible, setApiKey, setAnalysisThinking,
    setAnalysisReasoningEffort, apiKey, diagnosticThinking, omitReasoningParameter, decisionModel,
    transcriptionTokenLimit, transcriptionPromptMode, transcriptionRepeatPenalty,
    transcriptionPenaltyParameter, transcriptionFrequencyPenalty, secondAnalysisModel, arbitratorModel,
    diagnosticStrategy, analysisReasoningEffort, contextLength, gradingOutputTokens, analysisTemperature,
    analysisTopP, analysisTopK, criterionConcurrency, diagramGranularity, multimodalPrefixMode, callScheduling,
    sharedResponsesCorrection, sharedResponsesLab, detailedJustifications, criterionByCriterion, smartZoom,
    smartZoomBudget, inspectionConcurrency, smartZoomRejections, smartZoomCopyBudget, hybridVisualLogprobs,
    hybridVisualChoice, setTranscriptionTokenLimit, setTranscriptionPromptMode, setTranscriptionRepeatPenalty,
    setTranscriptionPenaltyParameter, setTranscriptionFrequencyPenalty, setCorrectionMethod,
    setSecondAnalysisModel, setArbitratorModel, setDiagnosticStrategy, setGradingOutputTokens,
    setAnalysisTemperature, setAnalysisTopP, setAnalysisTopK, setContextLength, setSmartZoom,
    setSmartZoomCopyBudget, setInspectionConcurrency, setSmartZoomRejections, setSmartZoomBudget,
    setHybridVisualChoice, setHybridVisualLogprobs, setCriterionConcurrency, setDiagramGranularity,
    setMultimodalPrefixMode, setCallScheduling, setSharedResponsesCorrection, setSharedResponsesLab,
    setDetailedJustifications, setCriterionByCriterion, setSelectedAiModelProfileId, setAiModelProfileMessage,
    setAiModelProfileTone, setAiModelProfileName, selectedAiModelProfileId, setAiModelProfiles,
    aiModelProfileName, setPendingAiProfileRemoval, detectedModels, verifiedSharedContext,
    setVerifiedSharedContext, setManagingEvaluationProfiles, setManagingAiProfiles, aiModelProfileMessage,
    aiModelProfileTone, availableModels, managingEvaluationProfiles, managingAiProfiles,
    pendingAiProfileRemoval,
  };
}
