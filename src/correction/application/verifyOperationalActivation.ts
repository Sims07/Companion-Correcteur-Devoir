import type { ImageInput } from '../ports/aiProvider.ts';
import { adoptExecutionProfile, checkExecutionProfile } from './adoptExecutionProfile.ts';
import type { CorrectionWorkload, OperationalCatalogues, OperationalConfiguration, ProfileRevision } from '../domain/operationalConfiguration.ts';
import type { CorrectionWorkspaceService } from './correctionWorkspaceService.ts';

const syntheticPage: ImageInput = { mimeType: 'image/png',
  base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jxioAAAAASUVORK5CYII=' };
const syntheticTarget = { key: 'verification-technique', criterionTitle: 'Image de test',
  criterionDescription: 'Sonde technique sans copie', title: 'Une flèche', description: 'Une flèche clairement visible' };
const syntheticContext = 'Image artificielle pour vérifier la disponibilité du mode décisionnel.';

type ActivationGateway = Pick<CorrectionWorkspaceService, 'checkReady' | 'discoverCompatibleModels' | 'probeVisualChoice' | 'probeVisualLogprobs'>;

export async function prepareOperationalActivation(
  service: ActivationGateway, read: (revision: string) => Promise<ProfileRevision | undefined>,
  configuration: OperationalConfiguration, revision: string, catalogues: OperationalCatalogues, signal: AbortSignal,
  category?: CorrectionWorkload,
) {
  const candidate = await read(revision);
  signal.throwIfAborted();
  if (!candidate) throw new Error('Cette méthode publiée a été retirée ou est introuvable.');
  const next = adoptExecutionProfile(configuration, candidate, catalogues, category ?? candidate.profile.validatedWorkload);
  // Unscoped legacy publications used only a model-check flow. The UI asks for
  // a category; it does not pretend the legacy method has new campaign evidence.
  if (candidate.profile.validatedWorkload) await verifyOperationalActivation(service, configuration, candidate, catalogues, signal);
  if (!await read(revision)) throw new Error('Cette méthode a été retirée pendant la vérification.');
  signal.throwIfAborted();
  return { candidate, next };
}

export async function verifyOperationalActivation(
  service: ActivationGateway,
  configuration: OperationalConfiguration, candidate: ProfileRevision, catalogues: OperationalCatalogues, signal: AbortSignal,
) {
  const snapshot = checkExecutionProfile(configuration, candidate, catalogues);
  const scope = candidate.profile.validatedWorkload;
  const checks = new Map<string, { endpoint: string; apiCompatible?: boolean; apiKey?: string; model: string }>();
  const add = (settings: typeof snapshot.standard, model?: string) => {
    if (model) checks.set(JSON.stringify([settings.endpoint, settings.apiKey, model]), { ...settings, model });
  };
  if (scope !== 'diagram') {
    add(snapshot.standard, snapshot.standard.visionModel);
    add({ ...snapshot.standard, ...snapshot.standard.decisionConnection }, snapshot.standard.analysisModel);
  }
  if (scope === 'diagram' || scope === 'mixed') add(snapshot.diagram, snapshot.diagram.analysisModel);
  for (const settings of checks.values()) {
    signal.throwIfAborted();
    if (settings.apiCompatible) {
      const models = await service.discoverCompatibleModels?.(settings.endpoint, settings.apiKey ?? '', signal);
      const entry = models?.find(model => model.name === settings.model);
      if (models && !entry) throw new Error(`Le modèle « ${settings.model} » est absent du serveur configuré.`);
      if (entry?.vision === false && (scope === 'diagram' || settings.model === snapshot.standard.visionModel))
        throw new Error(`Le modèle « ${settings.model} » ne prend pas en charge les images.`);
      if (entry?.tools === false && scope !== 'standard' && snapshot.diagram.smartZoom && settings.model === snapshot.diagram.analysisModel)
        throw new Error(`Le modèle « ${settings.model} » n’annonce pas la prise en charge des outils nécessaires au zoom.`);
    }
    await service.checkReady(settings, signal);
  }
  signal.throwIfAborted();
  const visual = snapshot.diagram;
  if (visual.hybridVisualLogprobs) {
    const result = await service.probeVisualLogprobs?.({
      ...visual, analysisModel: visual.analysisModel ?? '', apiCompatible: !!visual.apiCompatible,
      apiKey: visual.apiKey ?? '', correctionMethod: visual.correctionMethod,
    }, [syntheticPage], syntheticTarget, syntheticContext, signal);
    if (!result || result.status === 'unavailable') throw new Error('Les LogProbs ne sont pas confirmés sur ce modèle. ' + (result?.reason ?? ''));
  } else if (visual.hybridVisualChoice) {
    const result = await service.probeVisualChoice?.({
      ...visual, analysisModel: visual.analysisModel ?? '', apiKey: visual.apiKey ?? '',
    }, [syntheticPage], syntheticTarget, syntheticContext, signal);
    if (!result?.letter || result.technicalFailure) throw new Error('Le mode décisionnel visuel n’est pas confirmé sur ce modèle.');
  }

}
