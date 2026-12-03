import type { AiCallScheduling } from './aiCallScheduling.ts';
import { criterionLevels, type CriterionLevel, type DiagramGranularity } from './criterionConcurrency.ts';

export interface ModelBinding { connectionId: string; model: string }
export type ModelRole = 'generation' | 'diagram' | 'decision' | 'transcription';
export type ExecutionStrategy = 'generative' | 'decision' | 'visual-decision' | 'hybrid-choice' | 'hybrid-logprobs';
export type Capability = 'generation' | 'decision' | 'vision' | 'visual-choice' | 'logprobs' | 'shared-context' | 'zoom';
export interface InferenceParameters {
  /** Group all graphical criteria in one model call when supported. */
  criterionByCriterion?: boolean;
  thinking?: boolean;
  reasoningEffort?: 'on' | 'low' | 'medium' | 'high';
  omitReasoningParameter?: boolean;
  contextLength?: number;
  outputTokens?: number;
  temperature?: number;
  topP?: number;
  topK?: number;
  smartZoom?: boolean;
  zoomBudget?: number;
  smartZoomCopyBudget?: number;
  smartZoomRejections?: number;
  inspectionConcurrency?: 1 | 2 | 4 | 8;
  detailedJustifications?: boolean;
  historicalZoom?: boolean;
  independentDiagramContext?: boolean;
  reviewDiagramFacts?: boolean;
  prefixMode?: 'parallel' | 'first-useful' | 'sequential';
  sharedContext?: boolean;
  /** Portable options for the reading stage of a transcribed copy. */
  transcriptionTokenLimit?: number;
  transcriptionPromptMode?: 'auto' | 'ocr' | 'general';
  transcriptionRepeatPenalty?: number;
  transcriptionPenaltyParameter?: 'none' | 'frequency_penalty' | 'repeat_penalty';
  transcriptionFrequencyPenalty?: number;
}
export type ValidatedWorkload = 'standard' | 'diagram' | 'mixed';

export interface ExecutionProfile {
  version: 1;
  validatedWorkload?: ValidatedWorkload;
  validatedTransport?: import('./lmStudioTransport.ts').AiTransport;
  roles: Partial<Record<ModelRole, ModelBinding>>;
  strategy: ExecutionStrategy;
  scheduling: AiCallScheduling;
  concurrency: CriterionLevel | 'auto';
  granularity: DiagramGranularity;
  parameters?: InferenceParameters;
  required: readonly Capability[];
  fallback: 'none' | 'generate-on-abstention';
}
export type CapabilityCatalogue = (binding: ModelBinding) => readonly Capability[];
export interface ModelStep { binding: ModelBinding; capabilities: readonly Capability[] }
export interface ExecutionPlan {
  primary: ModelStep;
  fallback?: ModelStep;
  profile: ExecutionProfile;
}

export function resolveExecutionPlan(profile: ExecutionProfile, diagram: boolean, catalogue: CapabilityCatalogue): ExecutionPlan {
  if (profile.version !== 1) throw new Error('Version de profil non prise en charge.');
  if ((profile.concurrency !== 'auto' && !criterionLevels.includes(profile.concurrency)) || !['continuous', 'synchronized-waves'].includes(profile.scheduling)
    || !['auto', 'criterion', 'subcriterion'].includes(profile.granularity)) throw new Error('Paramètres d’exécution invalides.');
  const generation = (diagram && profile.roles.diagram) || profile.roles.generation;
  const decision = profile.roles.decision ?? generation;
  function step(binding: ModelBinding | undefined, capabilities: Capability[]): ModelStep {
    if (!binding?.connectionId.trim() || !binding.model.trim()) throw new Error('Connexion ou modèle manquant.');
    const required = [...new Set([...capabilities, ...profile.required, ...(diagram ? ['vision' as const] : [])])];
    const available = catalogue(binding);
    for (const capability of required) if (!available.includes(capability)) throw new Error('Capacité manquante : ' + capability);
    return { binding, capabilities: required };
  }
  const generationCapabilities: Capability[] = ['generation'];
  if (profile.parameters?.smartZoom) generationCapabilities.push('zoom');
  if (profile.parameters?.sharedContext) generationCapabilities.push('shared-context');
  const hybrid = profile.strategy === 'hybrid-choice' || profile.strategy === 'hybrid-logprobs';
  if (!['none', 'generate-on-abstention'].includes(profile.fallback) || (!hybrid && profile.fallback !== 'none'))
    throw new Error('Repli incompatible avec la stratégie.');
  let primary: ModelStep;
  switch (profile.strategy) {
    case 'generative': primary = step(generation, generationCapabilities); break;
    case 'visual-decision': primary = step(decision, ['vision', 'decision']); break;
    case 'decision': primary = step(decision, ['decision']); break;
    case 'hybrid-choice': primary = step(decision, ['vision', 'visual-choice']); break;
    case 'hybrid-logprobs': primary = step(decision, ['vision', 'logprobs']); break;
    default: throw new Error('Stratégie inconnue.');
  }
  return { primary, profile, fallback: profile.fallback === 'generate-on-abstention' ? step(generation, generationCapabilities) : undefined };
}
