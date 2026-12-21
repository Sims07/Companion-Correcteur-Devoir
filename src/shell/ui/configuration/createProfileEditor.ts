import type { AiModelConfiguration } from '../../../shared/domain/aiModelProfiles.ts';
import { experimentalPositiveThreshold } from '../../../correction/ports/hybridDiagramShortcut.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function createProfileEditor({
  modelSelection, modelSettings, copyPages, modelProfiles, correctionProgress, evaluationWorkspace,
  connectionForm, connectionTest,
}: Pick<WorkspaceBindings,
  'modelSelection' | 'modelSettings' | 'copyPages' | 'modelProfiles' | 'correctionProgress' |
  'evaluationWorkspace' | 'connectionForm' | 'connectionTest'
>) {
  const { changeGenerativeModel } = modelSelection;
  const {
    setDecisionModel, setVisionModel, setCorrectionMethod, setCriterionByCriterion, setDiagramGranularity,
    setCriterionConcurrency, setCallScheduling, setSharedResponsesCorrection, setSharedResponsesLab,
    setAnalysisThinking, setOmitReasoningParameter, setDetailedJustifications, setSmartZoom,
    setHybridVisualChoice, setHybridVisualLogprobs, setTranscriptionTokenLimit, setTranscriptionPromptMode,
    setTranscriptionRepeatPenalty, setTranscriptionPenaltyParameter, setTranscriptionFrequencyPenalty,
    setSmartZoomBudget, setSmartZoomCopyBudget, setInspectionConcurrency, setSmartZoomRejections,
    setMultimodalPrefixMode, setContextLength, setGradingOutputTokens, setAnalysisTemperature, setAnalysisTopP,
    setAnalysisTopK, aiModelProfiles, selectedAiModelProfileId, detectedModels, verifiedSharedContext,
    endpoint, apiKey, generativeModel,
  } = modelSettings;
  const { setTranscription } = copyPages;
  const { currentAiConfiguration } = modelProfiles;
  const { busy } = correctionProgress;
  const { pilotBusy } = evaluationWorkspace;
  const {
    connectingAi, connectionMessage, connectionTone, updateReasoning, updateAiTransport, updateAiEndpoint,
    updateAiKey, stopAiConnection,
  } = connectionForm;
  const { testAiConnection } = connectionTest;

  function updateAiConfiguration(patch: Partial<AiModelConfiguration>) {
    if (patch.generativeModel !== undefined) changeGenerativeModel(patch.generativeModel);
    if (patch.decisionModel !== undefined) setDecisionModel(patch.decisionModel);
    if (patch.visionModel !== undefined) setVisionModel(patch.visionModel);
    if (patch.correctionMethod !== undefined) setCorrectionMethod(patch.correctionMethod);
    if (patch.criterionByCriterion !== undefined) setCriterionByCriterion(patch.criterionByCriterion);
    if (patch.diagramGranularity !== undefined) setDiagramGranularity(patch.diagramGranularity);
    if (patch.criterionConcurrency !== undefined) setCriterionConcurrency(patch.criterionConcurrency);
    if (patch.callScheduling !== undefined) setCallScheduling(patch.callScheduling);
    if (patch.sharedResponsesCorrection !== undefined) setSharedResponsesCorrection(patch.sharedResponsesCorrection);
    if (patch.sharedResponsesLab !== undefined) setSharedResponsesLab(patch.sharedResponsesLab);
    if (patch.analysisThinking !== undefined) setAnalysisThinking(patch.analysisThinking);
    if (patch.omitReasoningParameter !== undefined) setOmitReasoningParameter(patch.omitReasoningParameter);
    if (patch.detailedJustifications !== undefined) setDetailedJustifications(patch.detailedJustifications);
    if (patch.smartZoom !== undefined) setSmartZoom(patch.smartZoom);
    if (patch.hybridVisualChoice !== undefined) setHybridVisualChoice(patch.hybridVisualChoice);
    if (patch.hybridVisualLogprobs !== undefined) setHybridVisualLogprobs(patch.hybridVisualLogprobs);
    if (patch.transcriptionTokenLimit !== undefined) setTranscriptionTokenLimit(patch.transcriptionTokenLimit);
    if (patch.transcriptionPromptMode !== undefined) setTranscriptionPromptMode(patch.transcriptionPromptMode);
    if (patch.transcriptionRepeatPenalty !== undefined) setTranscriptionRepeatPenalty(patch.transcriptionRepeatPenalty);
    if (patch.transcriptionPenaltyParameter !== undefined) setTranscriptionPenaltyParameter(patch.transcriptionPenaltyParameter);
    if (patch.transcriptionFrequencyPenalty !== undefined) setTranscriptionFrequencyPenalty(patch.transcriptionFrequencyPenalty);
    if (patch.smartZoomBudget !== undefined) setSmartZoomBudget(patch.smartZoomBudget);
    if (patch.smartZoomCopyBudget !== undefined) setSmartZoomCopyBudget(patch.smartZoomCopyBudget);
    if (patch.inspectionConcurrency !== undefined) setInspectionConcurrency(patch.inspectionConcurrency);
    if (patch.smartZoomRejections !== undefined) setSmartZoomRejections(patch.smartZoomRejections);
    if ('multimodalPrefixMode' in patch) setMultimodalPrefixMode(patch.multimodalPrefixMode);
    if ('contextLength' in patch) setContextLength(patch.contextLength);
    if ('gradingOutputTokens' in patch) setGradingOutputTokens(patch.gradingOutputTokens);
    if ('analysisTemperature' in patch) setAnalysisTemperature(patch.analysisTemperature);
    if ('analysisTopP' in patch) setAnalysisTopP(patch.analysisTopP);
    if ('analysisTopK' in patch) setAnalysisTopK(patch.analysisTopK);
    if (patch.visionModel !== undefined || patch.transcriptionTokenLimit !== undefined || patch.transcriptionPromptMode !== undefined
      || patch.transcriptionRepeatPenalty !== undefined || patch.transcriptionPenaltyParameter !== undefined
      || patch.transcriptionFrequencyPenalty !== undefined) setTranscription(null);
  }

  const selectedAiProfile = aiModelProfiles.find(profile => profile.id === selectedAiModelProfileId);
  const aiConfigurationFieldsProps = {
    configuration: currentAiConfiguration,
    hybridLogprobsThreshold: experimentalPositiveThreshold,
    models: detectedModels,
    profileName: selectedAiProfile?.name,
    savedConfiguration: selectedAiProfile?.configuration,
    sharedContextVerified: verifiedSharedContext?.endpoint === endpoint && verifiedSharedContext.apiKey === apiKey
      && verifiedSharedContext.analysisModel === generativeModel,
    disabled: busy || pilotBusy,
    connecting: connectingAi,
    connectionMessage,
    connectionTone,
    onChange: updateAiConfiguration,
    onReasoning: updateReasoning,
    onTransport: updateAiTransport,
    onEndpoint: updateAiEndpoint,
    onApiKey: updateAiKey,
    onConnect: () => { void testAiConnection(); },
    onCancel: stopAiConnection,
  };

  return {
    aiConfigurationFieldsProps, selectedAiProfile,
  };
}
