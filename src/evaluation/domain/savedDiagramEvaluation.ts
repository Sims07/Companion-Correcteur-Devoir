import { configuredMethod, configurationTransport, isHybridMethod } from '../../shared/domain/aiConfigurationCompatibility.ts';
import { resolveCriterionLevel } from '../../shared/domain/concurrencyCalibration.ts';
import { resolveDiagramGranularity } from '../../shared/domain/criterionConcurrency.ts';
import { hybridVisualLogprobIssue } from '../../shared/domain/hybridVisualLogprobs.ts';
import { supportsSharedResponsesContext } from '../../shared/domain/sharedResponsesContext.ts';
import type { AiModelProfile } from '../../shared/domain/aiModelProfiles.ts';
import { SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC } from './scientificDiagramFixtures.ts';

export const savedDiagramMethodLabels = {
  generative: 'Générative', 'hybrid-choice': 'Hybride décisionnel + génératif',
  'hybrid-logprobs': 'Hybride LogProbs + génératif',
  decision: 'Décisionnelle', 'visual-decision': 'Décision visuelle',
} as const;

/** Resolve once for the WHOLE battery. Never use a named Radar recipe to fill gaps. */
export function planSavedDiagramEvaluation(profile: AiModelProfile) {
  const configuration = structuredClone(profile.configuration);
  const strategy = configuredMethod(configuration);
  const hybrid = isHybridMethod(strategy);
  const transport = configurationTransport(configuration);
  const shared = configuration.sharedResponsesLab === true || configuration.sharedResponsesCorrection === true;
  const criteria = SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC.criteria.length;
  const requestedLevel = resolveCriterionLevel(configuration, criteria);
  const split = configuration.criterionByCriterion;
  const forceLeaves = strategy === 'hybrid-choice' || shared;
  const level = split && configuration.multimodalPrefixMode !== 'sequential' ? requestedLevel : 1;
  const granularity = forceLeaves ? 'subcriterion' : resolveDiagramGranularity(configuration.diagramGranularity, level, criteria);
  let issue: string | undefined;
  if (profile.mode !== 'single' || configuration.diagnosticStrategy !== 'single')
    issue = 'La batterie de schémas ne peut pas exécuter une comparaison ou un arbitrage. Choisissez un seul mode d’analyse.';
  else if (!configuration.analysisModel.trim() || !configuration.endpoint.trim())
    issue = 'Enregistrez un modèle d’analyse et son adresse dans le profil.';
  else if (configuration.correctionMethod !== 'generative')
    issue = 'Ce parcours de schémas exécute la génération directe et ses deux variantes hybrides, pas System One.';
  else if (configuration.hybridVisualChoice && configuration.hybridVisualLogprobs)
    issue = 'Deux variantes hybrides sont actives. Enregistrez celle que vous souhaitez mesurer.';
  else if (hybrid && !split)
    issue = 'L’hybride exige la correction par critère. Enregistrez ce réglage avant de lancer le test.';
  else if (forceLeaves && configuration.diagramGranularity === 'criterion')
    issue = 'Pour cette stratégie ou ce contexte mère, choisissez une granularité par sous-critère ou automatique.';
  else if (shared && (!split || strategy === 'hybrid-logprobs' || !supportsSharedResponsesContext(configuration)))
    issue = 'Le contexte mère exige Responses local et un découpage par sous-critère, sans LogProbs. Aucun changement de transport automatique.';
  else if (configuration.smartZoom && !transport.zoomAvailable)
    issue = 'Le zoom demandé nécessite Chat natif LM Studio ou Responses. Aucun changement de transport automatique.';
  else if (configuration.criterionConcurrency !== 'auto' && requestedLevel !== level)
    issue = 'Le parallélisme choisi est incompatible avec le mode séquentiel ou sans découpage.';
  else if (hybrid && !supportsSharedResponsesContext(configuration))
    issue = 'La sonde hybride exige Responses local sur ce parcours. Enregistrez cette adresse pour éviter une conversion automatique depuis Chat.';
  else if (hybrid)
    issue = hybridVisualLogprobIssue(configuration);
  return { issue, strategy, granularity, level, transport: transport.transport, shared, requested: configuration,
    applied: { ...configuration, sharedResponsesCorrection: shared, criterionConcurrency: level, diagramGranularity: granularity } };
}
