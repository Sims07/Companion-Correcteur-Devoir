import { useEffect, useRef, useState } from 'react';
import { awaitOrAbort } from '../../shared/domain/awaitOrAbort.ts';
import { describeAiConnectionFailure } from '../../shared/domain/aiConnectionDiagnostic.ts';
import type { AiModelConfiguration, AiModelOption } from '../../shared/domain/aiModelProfiles.ts';
import type { PublishedMethod } from '../../ai-engine/api/profile.ts';
import type { OllamaSettings } from '../../correction/ports/aiProvider.ts';
import type { OperationalConfigurationStorage } from '../../correction/ports/operationalConfigurationStorage.ts';
import type { CorrectionWorkspaceService } from '../../correction/application/correctionWorkspaceService.ts';
import { previousMethod, selectStandardMethod } from '../../correction/application/adoptExecutionProfile.ts';
import { prepareOperationalActivation } from '../../correction/application/verifyOperationalActivation.ts';
import { correctionMethodCards } from '../../correction/application/correctionMethodSettings.ts';
import { assignedMethod, correctionWorkloads, migrateMethodAssignments, migrateOperationalConfiguration, resolveOperationalExecution, operationalTransport, checkOperationalAddress,
  type OperationalCatalogues, type OperationalConfiguration, type CorrectionExecutionSnapshot,
  type TeacherConnection, type CorrectionWorkload } from '../../correction/domain/operationalConfiguration.ts';
const activationWaitSeconds = 60;

export type TeacherConnectionId = 'primary' | 'diagram' | 'decision';
export type TeacherConnectionFeedback = {
  status: 'running' | 'success' | 'error' | 'cancelled';
  message: string;
  models?: readonly AiModelOption[];
  startedAt?: number;
};

export function useTeacherAiConfiguration(
  service: Pick<CorrectionWorkspaceService, 'discoverCompatibleModels' | 'listModels' | 'checkReady' | 'probeVisualChoice' | 'probeVisualLogprobs'>,
  workload: CorrectionWorkload, readLegacyConfiguration: () => AiModelConfiguration,
  operationalStorage?: OperationalConfigurationStorage,
  listMethods?: () => Promise<PublishedMethod[]>,
  readPublishedMethod?: (revision: string) => Promise<PublishedMethod | undefined>,
  subscribeToPublishedProfiles?: (listener: () => void) => () => void,
) {
  const [operationalConfiguration, setOperationalConfiguration] = useState(() => migrateMethodAssignments(operationalStorage?.read() ?? migrateOperationalConfiguration(readLegacyConfiguration())));
  const latestConfiguration = useRef(operationalConfiguration);
  latestConfiguration.current = operationalConfiguration;
  const [teacherConnectionFeedback, setTeacherConnectionFeedback] = useState<Partial<Record<TeacherConnectionId, TeacherConnectionFeedback>>>({});
  const teacherConnectionRequest = useRef<{ id: TeacherConnectionId; controller: AbortController } | undefined>(undefined);
  const [teacherSettingsMessage, setTeacherSettingsMessage] = useState('');
  const [adoptingTeacherProfile, setAdoptingTeacherProfile] = useState(false);
  const adoptionRequest = useRef<AbortController | null>(null);
  const [confirmed, setConfirmed] = useState<PublishedMethod[]>([]);

  useEffect(() => {
    try { operationalStorage?.save(operationalConfiguration); }
    catch { setTeacherSettingsMessage('Le navigateur n’a pas pu enregistrer les paramètres de correction.'); }
  }, [operationalStorage, operationalConfiguration]);

  const [metadata, setMetadata] = useState<{ methods: PublishedMethod[]; ready?: boolean; error?: string }>({ methods: [] });
  useEffect(() => {
    if (!listMethods) return;
    let active = true;
    let request = 0;
    const refresh = () => {
      const ticket = ++request;
      setConfirmed([]);
      setMetadata({ methods: [] });
      void listMethods().then(methods => {
        if (active && request === ticket) setMetadata({ methods, ready: true });
      }).catch(() => {
        if (active && request === ticket) setMetadata({ methods: [], error: 'Lecture des méthodes du Laboratoire impossible.' });
      });
    };
    refresh();
    const unsubscribe = subscribeToPublishedProfiles?.(refresh);
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      unsubscribe?.();
      window.removeEventListener('focus', refresh);
    };
  }, [listMethods, subscribeToPublishedProfiles]);
  const allMethods = [...new Map([...metadata.methods, ...confirmed].map(method => [method.revision, method])).values()];
  const availability = new Map(allMethods.map(method => [method.revision, true]));
  for (const category of correctionWorkloads) {
    const candidate = assignedMethod(operationalConfiguration, category);
    if (metadata.ready && candidate?.profile.validatedWorkload && !availability.has(candidate.revision)) availability.set(candidate.revision, false);
  }

  const operationalCatalogues: OperationalCatalogues = {
    primary: teacherConnectionFeedback.primary?.models,
    diagram: teacherConnectionFeedback.diagram?.models,
    decision: teacherConnectionFeedback.decision?.models,
  };
  let teacherExecution: CorrectionExecutionSnapshot | undefined;
  let teacherConfigurationIssue: string | undefined;
  try {
    teacherExecution = resolveOperationalExecution(operationalConfiguration, operationalCatalogues, workload,
      listMethods ? availability : undefined);
  } catch (cause) {
    if (operationalConfiguration.primary.model || operationalConfiguration.diagram?.model)
      teacherConfigurationIssue = cause instanceof Error ? cause.message : 'La configuration de correction est incompatible.';
  }
  const teacherConnection = operationalTransport(operationalConfiguration.primary);
  const teacherSettings: OllamaSettings = teacherExecution?.standard ?? { ...teacherConnection, analysisModel: '', visionModel: '' };
  const teacherDiagramSettings = teacherExecution?.diagram ?? teacherSettings;
  const teacherGenerationModel = operationalConfiguration.primary.model;
  const teacherVisionModel = teacherSettings.visionModel ?? '';
  const teacherRunSettings = {
    ...teacherSettings, ...(teacherExecution ? { executionSnapshot: teacherExecution } : {}),
  };

  function updateOperationalConfiguration(next: OperationalConfiguration) {
    const changed = (a: TeacherConnection | undefined, b: TeacherConnection | undefined) =>
      a?.address !== b?.address || a?.provider !== b?.provider || a?.token !== b?.token;
    setTeacherConnectionFeedback(current => ({
      primary: changed(operationalConfiguration.primary, next.primary) ? undefined : current.primary,
      diagram: changed(operationalConfiguration.diagram?.connection, next.diagram?.connection) ? undefined : current.diagram,
      decision: changed(operationalConfiguration.decision?.connection, next.decision?.connection) ? undefined : current.decision,
    }));
    setTeacherSettingsMessage('');
    latestConfiguration.current = next;
    setOperationalConfiguration(next);
  }

  async function testTeacherConnection(id: TeacherConnectionId, connection: TeacherConnection) {
    if (teacherConnectionRequest.current) return;
    const controller = new AbortController();
    teacherConnectionRequest.current = { id, controller };
    const write = (value: TeacherConnectionFeedback) => setTeacherConnectionFeedback(current => ({ ...current, [id]: value }));
    write({ status: 'running', startedAt: Date.now(), message: 'Test en cours · lecture des modèles du serveur…' });
    const { endpoint, apiCompatible, apiKey } = operationalTransport(connection);
    try {
      checkOperationalAddress(connection);
      const models = await awaitOrAbort(async () => apiCompatible
        ? service.discoverCompatibleModels?.(endpoint, apiKey, controller.signal)
        : service.listModels(endpoint, controller.signal), controller.signal);
      controller.signal.throwIfAborted();
      write({ status: 'success', models, message: models?.length
        ? `Connexion réussie · ${models.length} modèle(s) détecté(s).`
        : 'Serveur joignable. Saisissez l’identifiant du modèle si le catalogue est indisponible.' });
    } catch (cause) {
      if (!controller.signal.aborted) write({ status: 'error', message: describeAiConnectionFailure(cause, endpoint, window.location.protocol) });
    } finally {
      if (teacherConnectionRequest.current?.controller === controller) teacherConnectionRequest.current = undefined;
    }
  }

  function cancelTeacherConnection() {
    const active = teacherConnectionRequest.current;
    if (!active) return;
    active.controller.abort();
    teacherConnectionRequest.current = undefined;
    setTeacherConnectionFeedback(current => ({
      ...current, [active.id]: { status: 'cancelled', message: 'Test de connexion interrompu.' },
    }));
  }

  async function adoptTeacherProfile(revision: string, category?: CorrectionWorkload) {
    if (!readPublishedMethod || adoptionRequest.current) return { activated: false, issue: 'Une vérification est déjà en cours ou le catalogue est indisponible.' };
    const controller = new AbortController();
    const original = latestConfiguration.current;
    adoptionRequest.current = controller;
    setAdoptingTeacherProfile(true);
    setTeacherSettingsMessage(`Vérification de la méthode et du serveur… Le chargement du modèle peut prendre jusqu’à ${activationWaitSeconds} secondes.`);
    const timeoutError = new Error(`Le serveur n’a pas confirmé le modèle après ${activationWaitSeconds} secondes. La méthode active n’a pas changé.`);
    try {
      const timeout = setTimeout(() => controller.abort(timeoutError), activationWaitSeconds * 1000);
      let activation: Awaited<ReturnType<typeof prepareOperationalActivation>>;
      try {
        activation = await awaitOrAbort(() => prepareOperationalActivation(service, readPublishedMethod, original,
          revision, operationalCatalogues, controller.signal, category), controller.signal);
      } finally { clearTimeout(timeout); }
      const { candidate, next } = activation;
      if (original !== latestConfiguration.current) throw new Error('Les réglages ont changé pendant le test. Réessayez.');
      setConfirmed(current => [...current.filter(method => method.revision !== revision), candidate]);
      setOperationalConfiguration(next);
      setTeacherSettingsMessage('Version adoptée pour les prochaines corrections.');
      return { activated: true };
    } catch (cause) {
      const reason = controller.signal.aborted ? controller.signal.reason : cause;
      const issue = reason instanceof Error ? reason.message : 'La méthode ne peut pas être activée.';
      setTeacherSettingsMessage(issue);
      return { activated: false, issue };
    } finally {
      adoptionRequest.current = null;
      setAdoptingTeacherProfile(false);
    }
  }

  const methodCards = correctionMethodCards(operationalConfiguration, operationalCatalogues, allMethods, listMethods ? availability : undefined);
  const switchToStandard = (category: CorrectionWorkload) => {
    setOperationalConfiguration(current => selectStandardMethod(current, category));
    setTeacherSettingsMessage(category === 'mixed' ? 'Routage par contenu rétabli.' : 'Profil Standard rétabli pour cette catégorie.');
  };
  const restorePrevious = (category: CorrectionWorkload) => {
    setOperationalConfiguration(current => previousMethod(current, category, operationalCatalogues, availability));
    setTeacherSettingsMessage('Méthode précédente compatible restaurée, ou Standard si aucune n’est disponible.');
  };

  return {
    operationalConfiguration, teacherExecution, teacherSettings, teacherDiagramSettings, teacherConnection,
    teacherGenerationModel, teacherVisionModel, teacherRunSettings, teacherConfigurationIssue,
    teacherConnectionFeedback, teacherSettingsMessage, adoptingTeacherProfile, updateOperationalConfiguration,
    testTeacherConnection, cancelTeacherConnection, adoptTeacherProfile, methodCards, switchToStandard, restorePrevious,
    catalogueIssue: metadata.error,
  };
}
