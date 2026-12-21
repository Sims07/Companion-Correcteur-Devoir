import { awaitOrAbort } from '../../../shared/domain/awaitOrAbort.ts';
import { describeAiConnectionFailure } from '../../../shared/domain/aiConnectionDiagnostic.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function createConnectionTest({ connectionForm, correctionProgress, evaluationWorkspace, modelSettings, services }: Pick<WorkspaceBindings,
  'connectionForm' | 'correctionProgress' | 'evaluationWorkspace' | 'modelSettings' | 'services'
>) {
  const { aiConnectionRequest, setConnectingAi, setConnectionTone, setConnectionMessage } = connectionForm;
  const { busy, setBusy } = correctionProgress;
  const { pilotBusy } = evaluationWorkspace;
  const {
    setDetectedModels, apiCompatible, endpoint, apiKey, secondAnalysisModel, setSecondAnalysisModel,
    arbitratorModel, setArbitratorModel,
  } = modelSettings;
  const { service } = services;

  async function testAiConnection() {
    if (aiConnectionRequest.current || busy || pilotBusy) return;
    const controller = new AbortController();
    const { signal } = controller;
    aiConnectionRequest.current = controller;
    setConnectingAi(true);
    setBusy(true);
    // Do not present a stale catalogue as current during a new detection or after failure.
    setDetectedModels([]);
    setConnectionTone('info');
    setConnectionMessage('Test de connexion en cours… Lecture du catalogue du serveur IA.');
    try {
      const models = await awaitOrAbort(async () => apiCompatible
        ? service.discoverCompatibleModels?.(endpoint, apiKey, signal)
        : service.listModels(endpoint, signal), signal);
      signal.throwIfAborted();
      if (!models) {
        setConnectionTone('warning');
        setConnectionMessage('Catalogue indisponible. Vous pouvez saisir l’identifiant du modèle manuellement.');
        return;
      }
      setDetectedModels(models);
      if (!apiCompatible) {
        if (!secondAnalysisModel && models[1]) setSecondAnalysisModel(models[1].name);
        if (!arbitratorModel && models[0]) setArbitratorModel(models[0].name);
      }
      setConnectionTone(models.length ? 'success' : 'warning');
      setConnectionMessage(models.length
        ? `Connexion réussie · ${models.length} modèle(s) disponible(s). Choisissez un modèle dans la liste.`
        : 'Serveur joignable. Le catalogue ne propose aucun modèle. Vous pouvez saisir un identifiant manuellement.');
    } catch (cause) {
      if (signal.aborted) return;
      setConnectionTone('error');
      setConnectionMessage(describeAiConnectionFailure(cause, endpoint, window.location.protocol));
    } finally {
      aiConnectionRequest.current = null;
      setConnectingAi(false);
      setBusy(false);
    }
  }

  return {
    testAiConnection,
  };
}
