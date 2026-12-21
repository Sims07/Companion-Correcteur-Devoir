import { EXPERT_CONFIGURATION_KEY } from '../../../evaluation/ports/expertConfiguration.ts';
import { useEffect, useMemo, useState } from 'react';
import {
  aiModelRoles, defaultAiModelConfiguration, newLocalConfiguration, removeAiModelProfiles,
  upsertAiModelProfile, type AiModelConfiguration, type AiModelProfile, type AnalysisReasoningEffort,
} from '../../../shared/domain/aiModelProfiles.ts';
import { aiModelProfilesKey } from './modelPreferences.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function useModelProfiles({
  modelSettings, connectionForm, copyPages, teacherModels, workspaceRoute, evaluationWorkspace,
  correctionProgress,
}: Pick<WorkspaceBindings,
  'modelSettings' | 'connectionForm' | 'copyPages' | 'teacherModels' | 'workspaceRoute' | 'evaluationWorkspace' |
  'correctionProgress'
>) {
  const {
    generativeModel, decisionModel, endpoint, apiCompatible, apiKey, visionModel, transcriptionTokenLimit,
    transcriptionPromptMode, transcriptionRepeatPenalty, transcriptionPenaltyParameter,
    transcriptionFrequencyPenalty, analysisModel, secondAnalysisModel, arbitratorModel, diagnosticStrategy,
    analysisThinking, analysisReasoningEffort, omitReasoningParameter, contextLength, gradingOutputTokens,
    analysisTemperature, analysisTopP, analysisTopK, criterionConcurrency, diagramGranularity,
    multimodalPrefixMode, callScheduling, sharedResponsesCorrection, sharedResponsesLab,
    detailedJustifications, criterionByCriterion, smartZoom, smartZoomBudget, inspectionConcurrency,
    smartZoomRejections, smartZoomCopyBudget, hybridVisualLogprobs, hybridVisualChoice, correctionMethod,
    setEndpoint, setApiCompatible, setApiKey, setVisionModel, setTranscriptionTokenLimit,
    setTranscriptionPromptMode, setTranscriptionRepeatPenalty, setTranscriptionPenaltyParameter,
    setTranscriptionFrequencyPenalty, setGenerativeModel, setDecisionModel, setCorrectionMethod,
    setSecondAnalysisModel, setArbitratorModel, setDiagnosticStrategy, setAnalysisThinking,
    setGradingOutputTokens, setAnalysisTemperature, setAnalysisTopP, setAnalysisTopK,
    setAnalysisReasoningEffort, setOmitReasoningParameter, setContextLength, setSmartZoom,
    setSmartZoomCopyBudget, setInspectionConcurrency, setSmartZoomRejections, setSmartZoomBudget,
    setHybridVisualChoice, setHybridVisualLogprobs, setCriterionConcurrency, setDiagramGranularity,
    setMultimodalPrefixMode, setCallScheduling, setSharedResponsesCorrection, setSharedResponsesLab,
    setDetailedJustifications, setCriterionByCriterion, setSelectedAiModelProfileId, setAiModelProfileMessage,
    setAiModelProfileTone, setAiModelProfileName, selectedAiModelProfileId, aiModelProfiles,
    setAiModelProfiles, aiModelProfileName, setPendingAiProfileRemoval,
  } = modelSettings;
  const { resetAiConnectionResult } = connectionForm;
  const { setTranscription } = copyPages;
  const { teacherConnection, operationalConfiguration, teacherGenerationModel } = teacherModels;
  const { setError, interfaceMode } = workspaceRoute;
  const { setSelectedEvaluationProfileIds, setEvaluationEditorOpen, pilotBusy } = evaluationWorkspace;
  const { busy } = correctionProgress;

  const currentAiConfiguration = useMemo<AiModelConfiguration>(() => ({ generativeModel, decisionModel, endpoint, apiCompatible, apiKey, visionModel, transcriptionTokenLimit, transcriptionPromptMode, transcriptionRepeatPenalty, transcriptionPenaltyParameter, transcriptionFrequencyPenalty, analysisModel, secondAnalysisModel, arbitratorModel, diagnosticStrategy, analysisThinking, analysisReasoningEffort, omitReasoningParameter, contextLength, gradingOutputTokens, analysisTemperature, analysisTopP, analysisTopK, criterionConcurrency, diagramGranularity, multimodalPrefixMode, callScheduling, sharedResponsesCorrection, sharedResponsesLab, detailedJustifications, criterionByCriterion, smartZoom, smartZoomBudget, inspectionConcurrency, smartZoomRejections, smartZoomCopyBudget, hybridVisualLogprobs, hybridVisualChoice, correctionMethod }), [generativeModel, decisionModel, endpoint, apiCompatible, apiKey, visionModel, transcriptionTokenLimit, transcriptionPromptMode, transcriptionRepeatPenalty, transcriptionPenaltyParameter, transcriptionFrequencyPenalty, analysisModel, secondAnalysisModel, arbitratorModel, diagnosticStrategy, analysisThinking, analysisReasoningEffort, omitReasoningParameter, contextLength, gradingOutputTokens, analysisTemperature, analysisTopP, analysisTopK, criterionConcurrency, diagramGranularity, multimodalPrefixMode, callScheduling, sharedResponsesCorrection, sharedResponsesLab, detailedJustifications, criterionByCriterion, smartZoom, smartZoomBudget, inspectionConcurrency, smartZoomRejections, smartZoomCopyBudget, hybridVisualLogprobs, hybridVisualChoice, correctionMethod]);
  useEffect(() => {
    try { window.localStorage.setItem(EXPERT_CONFIGURATION_KEY, JSON.stringify(currentAiConfiguration)); }
    catch { /* The current settings remain usable for this session if storage is unavailable. */ }
  }, [currentAiConfiguration]);

  function applyAiModelProfile(profile: AiModelProfile) {
    setEndpoint(profile.configuration.endpoint);
    setApiCompatible(profile.configuration.apiCompatible);
    setApiKey(profile.configuration.apiKey);
    setVisionModel(profile.configuration.visionModel);
    setTranscriptionTokenLimit(profile.configuration.transcriptionTokenLimit);
    setTranscriptionPromptMode(profile.configuration.transcriptionPromptMode);
    setTranscriptionRepeatPenalty(profile.configuration.transcriptionRepeatPenalty);
    setTranscriptionPenaltyParameter(profile.configuration.transcriptionPenaltyParameter);
    setTranscriptionFrequencyPenalty(profile.configuration.transcriptionFrequencyPenalty);
    const roles = aiModelRoles(profile.configuration);
    setGenerativeModel(roles.generativeModel);
    setDecisionModel(roles.decisionModel);
    setCorrectionMethod(profile.configuration.correctionMethod);
    setSecondAnalysisModel(profile.configuration.secondAnalysisModel);
    setArbitratorModel(profile.configuration.arbitratorModel);
    setDiagnosticStrategy(profile.configuration.diagnosticStrategy);
    setAnalysisThinking(profile.configuration.analysisThinking);
    setGradingOutputTokens(profile.configuration.gradingOutputTokens);
    setAnalysisTemperature(profile.configuration.analysisTemperature);
    setAnalysisTopP(profile.configuration.analysisTopP);
    setAnalysisTopK(profile.configuration.analysisTopK);
    setAnalysisReasoningEffort(profile.configuration.analysisReasoningEffort ?? 'medium');
    setOmitReasoningParameter(profile.configuration.omitReasoningParameter === true);
    setContextLength(profile.configuration.contextLength);
    setSmartZoom(profile.configuration.smartZoom === true);
    setSmartZoomCopyBudget(profile.configuration.smartZoomCopyBudget);
    setInspectionConcurrency(profile.configuration.inspectionConcurrency);
    setSmartZoomRejections(profile.configuration.smartZoomRejections);
    setSmartZoomBudget(profile.configuration.smartZoomBudget);
    setHybridVisualChoice(profile.configuration.hybridVisualChoice === true);
    setHybridVisualLogprobs(!profile.configuration.hybridVisualChoice && profile.configuration.hybridVisualLogprobs === true);
    setCriterionConcurrency(profile.configuration.criterionConcurrency ?? 1);
    setDiagramGranularity(profile.configuration.diagramGranularity ?? 'auto');
    setMultimodalPrefixMode(profile.configuration.multimodalPrefixMode);
    setCallScheduling(profile.configuration.callScheduling);
    setSharedResponsesCorrection(profile.configuration.sharedResponsesCorrection === true);
    setSharedResponsesLab(profile.configuration.sharedResponsesLab === true);
    setDetailedJustifications(profile.configuration.detailedJustifications === true);
    setCriterionByCriterion(profile.configuration.criterionByCriterion);
    setSelectedAiModelProfileId(profile.id);
    setAiModelProfileMessage('Profil « ' + profile.name + ' » chargé.');
    setAiModelProfileTone('info');
    resetAiConnectionResult();
    setTranscription(null);
  }

  function copyTeacherConnectionToLaboratory() {
    applyAiModelProfile({
      id: '',
      name: 'Réglages IA du professeur',
      mode: 'single',
      updatedAt: '',
      configuration: {
        ...currentAiConfiguration,
        ...teacherConnection,
        visionModel: operationalConfiguration.transcription || teacherGenerationModel,
        analysisModel: teacherGenerationModel,
        generativeModel: teacherGenerationModel,
        correctionMethod: 'generative',
      },
    });
    setAiModelProfileName('');
  }

  function createNewAiModelProfile() {
    setSelectedAiModelProfileId('');
    setAiModelProfileName('');
    setAiModelProfileTone('info');
    setAiModelProfileMessage('Nouvelle configuration : renseignez les modèles puis enregistrez.');
    setEndpoint(newLocalConfiguration.endpoint);
    setApiCompatible(true);
    setApiKey('');
    setVisionModel('');
    setGenerativeModel('');
    setDecisionModel('');
    setSecondAnalysisModel('');
    setArbitratorModel('');
    setDiagnosticStrategy('single');
    setCorrectionMethod(defaultAiModelConfiguration.correctionMethod);
    setAnalysisThinking(false);
    setGradingOutputTokens(undefined);
    setAnalysisTemperature(undefined);
    setAnalysisTopP(undefined);
    setAnalysisTopK(undefined);
    setAnalysisReasoningEffort('medium');
    setOmitReasoningParameter(false);
    setContextLength(undefined);
    setSmartZoom(false);
    setDetailedJustifications(false);
    setSharedResponsesLab(false);
    setHybridVisualLogprobs(false);
    setCriterionByCriterion(true);
    resetAiConnectionResult();
  }

  const [radarProfileId, setRadarProfileId] = useState('');
  const biologyProfileSelection = {
    preferredProfileId: radarProfileId || selectedAiModelProfileId,
    onChooseProfile: setRadarProfileId,
    onReasoningChange(profile: AiModelProfile, mode: AnalysisReasoningEffort | 'off' | 'default') {
      const enabled = mode !== 'off' && mode !== 'default';
      const effort = mode === 'off' || mode === 'default' ? profile.configuration.analysisReasoningEffort ?? 'medium' : mode;
      const configuration = { ...profile.configuration, analysisThinking: enabled, analysisReasoningEffort: effort, omitReasoningParameter: mode === 'default' };
      const next = aiModelProfiles.map(item => item.id === profile.id
        ? { ...item, configuration, updatedAt: new Date().toISOString() } : item);
      try {
        window.localStorage.setItem(aiModelProfilesKey, JSON.stringify(next));
      } catch {
        setError('Impossible d’enregistrer le raisonnement du profil sur cet appareil.');
        return;
      }
      setAiModelProfiles(next);
      if (profile.id === selectedAiModelProfileId) {
        setAnalysisThinking(enabled);
        setAnalysisReasoningEffort(effort);
        setOmitReasoningParameter(configuration.omitReasoningParameter);
      }
    },
  };

  function saveAiModelProfile() {
    const name = aiModelProfileName.trim();
    if (!name) { setAiModelProfileTone('warning'); setAiModelProfileMessage('Donnez un nom à cette configuration avant de l’enregistrer.'); return; }
    const profile: AiModelProfile = {
      id: selectedAiModelProfileId || 'ai-profile-' + Date.now(),
      name,
      mode: diagnosticStrategy,
      configuration: currentAiConfiguration,
      updatedAt: new Date().toISOString(),
    };
    const next = upsertAiModelProfile(aiModelProfiles, profile);
    setAiModelProfiles(next);
    setSelectedAiModelProfileId(profile.id);
    setAiModelProfileName(profile.name);
    setAiModelProfileMessage('Profil « ' + profile.name + ' » enregistré.');
    setAiModelProfileTone('success');
    try {
      window.localStorage.setItem(aiModelProfilesKey, JSON.stringify(next));
      // Creating the first profile should make its experiment runnable directly.
      setSelectedEvaluationProfileIds((current) => current.length ? current : [profile.id]);
      if (interfaceMode === 'diagnostic') setEvaluationEditorOpen(false);
    } catch { setAiModelProfileTone('error'); setAiModelProfileMessage('Le navigateur n’a pas pu enregistrer ce profil. Vérifiez son espace de stockage.'); }
  }

  function deleteAiModelProfiles(profileIds: readonly string[]): boolean {
    if (busy || pilotBusy || profileIds.length === 0) return false;
    const toRemove = new Set(profileIds);
    const removed = aiModelProfiles.filter((profile) => toRemove.has(profile.id));
    if (removed.length === 0) return false;
    const next = removeAiModelProfiles(aiModelProfiles, profileIds);
    try {
      // One atomic localStorage write; keep React state unchanged if saving fails.
      window.localStorage.setItem(aiModelProfilesKey, JSON.stringify(next));
    } catch {
      setAiModelProfileTone('error');
      setAiModelProfileMessage('Impossible de supprimer les configurations : le stockage local est indisponible.');
      return false;
    }
    setAiModelProfiles(next);
    setSelectedEvaluationProfileIds((current) => current.filter((id) => !toRemove.has(id)));
    if (toRemove.has(selectedAiModelProfileId)) {
      // Active editor settings and evaluation archives are independent.
      setSelectedAiModelProfileId('');
      setAiModelProfileName('');
    }
    setAiModelProfileTone('success');
    setAiModelProfileMessage(removed.length + ' configuration(s) supprimée(s) de cet appareil. '
      + next.length + ' conservée(s). Les réglages actuels, les copies et l’historique restent inchangés.');
    setPendingAiProfileRemoval(null);
    return true;
  }

  function deleteAiModelProfile(profile: AiModelProfile) {
    return deleteAiModelProfiles([profile.id]);
  }

  return {
    currentAiConfiguration, applyAiModelProfile, saveAiModelProfile, biologyProfileSelection,
    createNewAiModelProfile, copyTeacherConnectionToLaboratory, deleteAiModelProfiles, deleteAiModelProfile,
  };
}
