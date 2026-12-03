import { resolveExecutionPlan, type ExecutionProfile, type Capability } from './profile.ts';

const flags = ['thinking','criterionByCriterion','omitReasoningParameter','smartZoom','sharedContext','detailedJustifications','historicalZoom','independentDiagramContext','reviewDiagramFacts'];
const numeric = ['contextLength','outputTokens','temperature','topK','topP','zoomBudget','smartZoomCopyBudget','smartZoomRejections'];
const capabilities: Capability[] = ['generation','decision','vision','visual-choice','logprobs','shared-context','zoom'];
const keysOnly = (value: object, allowed: string[]) => Object.keys(value).every(key => allowed.includes(key));
// LM Studio's model IDs can select a quantization with @4bit or @Q4_K_M.
// Do not accept arbitrary @ suffixes, URLs, credentials or control characters.
function portableModelId(id: string) {
  if (/\s/.test(id)) return false;
  const match = /^(.*?)(?:@(?:\d+(?:\.\d+)?bit|q[0-9][a-z0-9_-]*|(?:b?f)p?16|fp32))?$/i.exec(id);
  const model = match?.[1];
  return Boolean(model && !/:\/\/|[?#@\s\x00-\x1f\x7f]/.test(model));
}

function parameter(key: string, value: unknown) {
  if (value === undefined) return true;
  if (flags.includes(key)) return typeof value === 'boolean';
  if (numeric.includes(key)) return typeof value === 'number' && Number.isFinite(value) && value >= 0;
  if (key === 'inspectionConcurrency') return [1,2,4,8].some(n => n === value);
  if (key === 'transcriptionTokenLimit') return typeof value === 'number' && Number.isInteger(value) && value >= 128 && value <= 2048;
  if (key === 'transcriptionRepeatPenalty') return typeof value === 'number' && value >= 1 && value <= 2;
  if (key === 'transcriptionFrequencyPenalty') return typeof value === 'number' && value >= 0 && value <= 2;
  if (typeof value !== 'string') return false;
  if (key === 'transcriptionPromptMode') return ['auto','ocr','general'].includes(value);
  if (key === 'transcriptionPenaltyParameter') return ['none','frequency_penalty','repeat_penalty'].includes(value);
  if (key === 'prefixMode') return ['parallel','sequential','first-useful'].includes(String(value));
  return key === 'reasoningEffort' && ['on','low','medium','high'].includes(String(value));
}
/** Imported reports are untrusted. Only portable model bindings and known settings may be published. */
export function promotionCompatibility(p: ExecutionProfile): string | undefined {
  try {
    if (!keysOnly(p,['version','validatedTransport','validatedWorkload','roles','strategy','scheduling','concurrency','granularity','parameters','required','fallback'])
      || !['standard','diagram','mixed'].includes(p.validatedWorkload ?? '')
      || !['ollama','openai','lmstudio-chat','lmstudio-responses'].includes(p.validatedTransport ?? '')
      || !keysOnly(p.roles,['generation','diagram','decision','transcription'])
      || !Array.isArray(p.required) || p.required.some(c => !capabilities.includes(c))
      || Object.values(p.roles).some(b => b && (!keysOnly(b,['connectionId','model']) || b.connectionId !== 'primary'
        || typeof b.model !== 'string' || !portableModelId(b.model)))
      || Object.entries(p.parameters ?? {}).some(([k,v]) => !parameter(k,v))) return 'Paramètres inconnus ou non portables.';
    const diagram = p.validatedWorkload === 'diagram';
    const hybrid = p.strategy.startsWith('hybrid-');
    if ((diagram && ['decision','visual-decision'].includes(p.strategy)) || (!diagram && p.parameters?.criterionByCriterion === false)
      || (hybrid && (!diagram || p.fallback !== 'generate-on-abstention' || !p.validatedTransport?.startsWith('lmstudio-')))
      || (p.parameters?.smartZoom && !p.validatedTransport?.startsWith('lmstudio-'))
      || (p.parameters?.sharedContext && p.validatedTransport !== 'lmstudio-responses')) return 'Stratégie incompatible avec le transport ou la catégorie.';
    resolveExecutionPlan(p,diagram,() => capabilities);
  } catch { return 'Le moteur ne peut pas exécuter ce profil.'; }
}
