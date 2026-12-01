import { useEffect, useRef, useState } from 'react';
import { awaitOrAbort } from '../../shared/domain/awaitOrAbort.ts';
import { describeAiConnectionFailure } from '../../shared/domain/aiConnectionDiagnostic.ts';
import type { AiModelConfiguration, AiModelOption } from '../../shared/domain/aiModelProfiles.ts';
import type { ExecutionProfile } from '../../ai-engine/api/profile.ts';
import type { OllamaSettings } from '../../correction/ports/aiProvider.ts';
import type { OperationalConfigurationStorage } from '../../correction/ports/operationalConfigurationStorage.ts';
import type { CorrectionWorkspaceService } from '../../correction/application/correctionWorkspaceService.ts';
import { operationalProfileStore } from '../../correction/application/adoptExecutionProfile.ts';
import { migrateOperationalConfiguration, resolveOperationalExecution, operationalTransport, checkOperationalAddress,
  type OperationalCatalogues, type OperationalConfiguration, type CorrectionExecutionSnapshot,
  type TeacherConnection, type CorrectionWorkload } from '../../correction/domain/operationalConfiguration.ts';
export type TeacherConnectionId = 'primary' | 'diagram' | 'decision';
export type TeacherConnectionFeedback = {
  status: 'running' | 'success' | 'error' | 'cancelled';
  message: string;
  models?: readonly AiModelOption[];
  startedAt?: number;
};

export function useTeacherAiConfiguration(
  service: Pick<CorrectionWorkspaceService, 'discoverCompatibleModels' | 'listModels'>,
  workload: CorrectionWorkload, readLegacyConfiguration: () => AiModelConfiguration,
  operationalStorage?: OperationalConfigurationStorage,
  readPublishedProfile?: (revision: string) => Promise<ExecutionProfile | undefined>,
  subscribeToPublishedProfiles?: (listener: () => void) => () => void,
) {
  const [operationalConfiguration, setOperationalConfiguration] = useState(() => operationalStorage?.read() ?? migrateOperationalConfiguration(readLegacyConfiguration()));
  const [teacherConnectionFeedback, setTeacherConnectionFeedback] = useState<Partial<Record<TeacherConnectionId, TeacherConnectionFeedback>>>({});
  const teacherConnectionRequest = useRef<{ id: TeacherConnectionId; controller: AbortController } | undefined>(undefined);
  const [teacherSettingsMessage, setTeacherSettingsMessage] = useState('');
  const [adoptingTeacherProfile, setAdoptingTeacherProfile] = useState(false);
  const adoptionRequest = useRef(false);

  useEffect(() => {
    try { operationalStorage?.save(operationalConfiguration); }
    catch { setTeacherSettingsMessage('Le navigateur n’a pas pu enregistrer les paramètres de correction.'); }
  }, [operationalStorage, operationalConfiguration]);

  const adopted = operationalConfiguration.adopted.at(-1);
  // Only versions managed by the Laboratory have a revocation lifecycle.
  const currentRevision = adopted?.profile.validatedWorkload ? adopted.revision : undefined;
  const [verification, setVerification] = useState<{ revision: string; available: boolean }>();
  useEffect(() => {
    if (!currentRevision || !readPublishedProfile) return;
    let active = true;
    let request = 0;
    const refresh = () => {
      const ticket = ++request;
      void readPublishedProfile(currentRevision).then(profile => {
        if (active && request === ticket) setVerification({ revision: currentRevision, available: Boolean(profile) });
      }).catch(() => {
        if (active && request === ticket) setVerification({ revision: currentRevision, available: false });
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
  }, [currentRevision, readPublishedProfile, subscribeToPublishedProfiles]);

  const operationalCatalogues: OperationalCatalogues = {
    primary: teacherConnectionFeedback.primary?.models,
    diagram: teacherConnectionFeedback.diagram?.models,
    decision: teacherConnectionFeedback.decision?.models,
  };
  let teacherExecution: CorrectionExecutionSnapshot | undefined;
  let teacherConfigurationIssue: string | undefined;
  try {
    const check = currentRevision && readPublishedProfile;
    if (check && verification?.revision !== currentRevision) throw new Error('Vérification de la version publiée…');
    if (check && verification?.available === false) throw new Error('Cette version est indisponible ou révoquée. Revenez au profil précédent dans les réglages de correction.');
    teacherExecution = resolveOperationalExecution(operationalConfiguration, operationalCatalogues, workload);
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

  async function adoptTeacherProfile(revision: string) {
    if (!readPublishedProfile || adoptionRequest.current) return;
    adoptionRequest.current = true;
    setAdoptingTeacherProfile(true);
    setTeacherSettingsMessage('Vérification de la version publiée…');
    try {
      const profile = await readPublishedProfile(revision);
      if (!profile) throw new Error('Cette version publiée est introuvable.');
      const store = operationalProfileStore(() => operationalConfiguration, setOperationalConfiguration, () => operationalCatalogues);
      await store.adopt(revision, profile);
      setTeacherSettingsMessage('Version adoptée pour les prochaines corrections.');
    } catch (cause) {
      setTeacherSettingsMessage(cause instanceof Error ? cause.message : 'Le profil ne peut pas être adopté.');
    } finally {
      adoptionRequest.current = false;
      setAdoptingTeacherProfile(false);
    }
  }

  return {
    operationalConfiguration, teacherExecution, teacherSettings, teacherDiagramSettings, teacherConnection,
    teacherGenerationModel, teacherVisionModel, teacherRunSettings, teacherConfigurationIssue,
    teacherConnectionFeedback, teacherSettingsMessage, adoptingTeacherProfile, updateOperationalConfiguration,
    testTeacherConnection, cancelTeacherConnection, adoptTeacherProfile,
  };
}
