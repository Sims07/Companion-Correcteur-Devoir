import type { AiModelConfiguration, AiModelOption } from './aiModelProfiles.ts';
import { configurationCompatibility, isRestricted, reasoningOptions, type ConfigurationPath } from './aiConfigurationCompatibility.ts';

export const aiPresets = {
  quick: { label: 'Correction rapide', description: 'Générative, avec requêtes indépendantes et jusqu’à quatre appels en parallèle sur les schémas.' },
  thorough: { label: 'Correction approfondie', description: 'Générative, avec preuves détaillées et zoom lorsque le parcours le permet.' },
  'hybrid-choice': { label: 'Hybride décisionnelle', description: 'Décision visuelle courte et repli génératif sur les schémas.' },
  'hybrid-logprobs': { label: 'Hybride logprobs', description: 'Sonde les probabilités et utilise le seuil existant avant de passer au génératif.' },
  cache: { label: 'Cache multimodal', description: 'Expérimental · contexte mère partagé et quatre appels en parallèle au laboratoire.' },
  custom: { label: 'Personnalisée', description: 'Continuez avec les réglages actuels.' },
} as const;

export type AiPreset = keyof typeof aiPresets;

export function buildAiPreset(preset: AiPreset, config: AiModelConfiguration, context: {
  path: ConfigurationPath; models?: readonly AiModelOption[]; allowLabPreset?: boolean; sharedContextVerified?: boolean;
}) {
  const patch: Partial<AiModelConfiguration> = {};
  const adaptations: string[] = [];
  if (preset === 'custom') return { patch, adaptations };

  const hybrid = preset === 'hybrid-choice' || preset === 'hybrid-logprobs';
  // Users choose the active family explicitly. The remembered model IDs and route stay intact.
  Object.assign(patch, {
    correctionMethod: 'generative',
    hybridVisualChoice: preset === 'hybrid-choice',
    hybridVisualLogprobs: preset === 'hybrid-logprobs',
    sharedResponsesLab: preset === 'cache',
    criterionByCriterion: true,
  });
  const next = { ...config, ...patch };
  const compatibility = configurationCompatibility(next, context);
  const eligibility = hybrid ? compatibility.methods[preset] : preset === 'cache' ? compatibility.sharedContext : undefined;
  if (eligibility && isRestricted(eligibility)) return { patch: {}, adaptations, eligibility };

  if (preset === 'quick') {
    Object.assign(patch, { detailedJustifications: false, smartZoom: false, multimodalPrefixMode: undefined });
    Object.assign(patch, { diagramGranularity: 'subcriterion', criterionConcurrency: 4 });
    const reasoning = reasoningOptions({ ...next, smartZoom: false }, context.models ?? []);
    if (!reasoning.canDisable) adaptations.push('Le catalogue du modèle ne propose pas de mode Thinking désactivé. Le réglage a été conservé.');
    else if (reasoning.mode === 'default' && !reasoning.nativeOptions?.includes('off'))
      adaptations.push('Le profil laisse le fournisseur choisir le raisonnement. Vérifiez auprès du serveur s’il prend en charge la désactivation.');
    else Object.assign(patch, { analysisThinking: false, omitReasoningParameter: false });
  }
  if (preset === 'thorough') {
    Object.assign(patch, { detailedJustifications: true, diagramGranularity: 'auto' });
    if (!isRestricted(compatibility.zoom)) patch.smartZoom = true;
    else adaptations.push(compatibility.zoom.explanation);
  }
  if (preset === 'cache') Object.assign(patch, { criterionConcurrency: 4 });
  if (preset === 'hybrid-choice') patch.diagramGranularity = 'subcriterion';
  return { patch, adaptations, eligibility };
}
