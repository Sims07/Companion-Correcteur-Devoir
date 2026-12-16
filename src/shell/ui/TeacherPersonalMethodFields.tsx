import { DesignSystemSelect, Field, Switch, TextInput } from '../../shared/ui/design-system/index.ts';
import { criterionLevels } from '../../ai-engine/api/execution.ts';
import type { ExecutionStrategy, InferenceParameters } from '../../ai-engine/api/profile.ts';
import { inOptions, personalNumericSettings, personalStrategies, readPersonalMethod,
  type PersonalCorrectionMethod, type PersonalWorkload } from '../../correction/domain/personalCorrectionMethod.ts';

export const methodNames: Record<ExecutionStrategy, string> = {
  generative: 'Générative', decision: 'Décisionnelle', 'visual-decision': 'Décisionnelle sur image',
  'hybrid-choice': 'Hybride décisionnelle + générative adaptative', 'hybrid-logprobs': 'Hybride LogProbs',
};

const numericLabels = {
  contextLength: 'Longueur du contexte',
  outputTokens: 'Limite de tokens de sortie',
  temperature: 'Température',
  topP: 'Top-p',
  topK: 'Top-k',
  zoomBudget: 'Zooms par élément',
  smartZoomCopyBudget: 'Zooms par copie',
  smartZoomRejections: 'Rejets de zoom par élément',
  transcriptionTokenLimit: 'Limite de tokens de lecture',
  transcriptionRepeatPenalty: 'Pénalité de répétition (lecture)',
  transcriptionFrequencyPenalty: 'Pénalité de fréquence (lecture)',
} as const;

const optionLabels = {
  auto: 'Automatique', criterion: 'Par critère', subcriterion: 'Par sous-critère',
  continuous: 'Continu', 'synchronized-waves': 'Vagues synchronisées',
  on: 'Activé', low: 'Faible', medium: 'Moyen', high: 'Élevé',
  parallel: 'Parallèle', 'first-useful': 'Premier appel utile', sequential: 'Séquentiel',
  ocr: 'OCR', general: 'Générale', none: 'Aucune', frequency_penalty: 'Fréquence', repeat_penalty: 'Répétition',
} as const;

export function TeacherPersonalMethodFields({ category, title, value, disabled, onChange, canShareTextContext }: {
  category: PersonalWorkload;
  title: string;
  value: PersonalCorrectionMethod;
  disabled: boolean;
  canShareTextContext?: boolean;
  onChange(next: PersonalCorrectionMethod): void;
}) {
  const prefix = 'personal-method-' + category;
  const diagram = category === 'diagram';
  const generative = value.strategy !== 'decision' && value.strategy !== 'visual-decision';
  const hybrid = value.strategy === 'hybrid-choice' || value.strategy === 'hybrid-logprobs';
  function setParameter<K extends keyof InferenceParameters>(key: K, next: InferenceParameters[K]) {
    const changed = { ...value, parameters: { ...value.parameters, [key]: next } };
    onChange(readPersonalMethod(changed, category) ?? value);
  }

  function option<T extends string | number>(key: string, label: string, values: readonly T[], current: T | undefined, change: (next: T | undefined) => void, optional = false) {
    const id = prefix + '-' + key;
    return <Field label={label} htmlFor={id}>
      <DesignSystemSelect id={id} value={current ?? ''} onChange={event => {
        change(values.find(item => String(item) === event.target.value));
      }}>
        {optional && <option value="">Par défaut</option>}
        {values.map(item => <option value={item} key={item}>{optionLabels[item as keyof typeof optionLabels] ?? (typeof item === 'number' ? '×' + item : item)}</option>)}
      </DesignSystemSelect>
    </Field>;
  }

  function numeric(key: keyof typeof personalNumericSettings) {
    const id = prefix + '-' + key;
    const field = personalNumericSettings[key];
    return <Field key={key} label={numericLabels[key]} htmlFor={id}>
      <TextInput id={id} key={String(value.parameters[key])} type="number" defaultValue={value.parameters[key] ?? ''}
        min={field.min} max={field.max} step={field.step} placeholder="Par défaut"
        onBlur={event => {
          const field = event.currentTarget;
          if (!field.validity.valid) {
            field.value = String(value.parameters[key] ?? '');
            return;
          }
          setParameter(key, field.value === '' ? undefined : field.valueAsNumber);
        }} />
    </Field>;
  }

  function toggle(key: keyof Pick<InferenceParameters, 'thinking' | 'omitReasoningParameter' | 'smartZoom' | 'sharedContext'
    | 'detailedJustifications' | 'criterionByCriterion' | 'historicalZoom' | 'independentDiagramContext' | 'reviewDiagramFacts'>,
    label: string, initial = false, unavailable = false) {
    return <label className="teacher-ai-connection-toggle">
      <span>{label}</span>
      <Switch disabled={unavailable} checked={value.parameters[key] ?? initial} onChange={event => setParameter(key, event.target.checked)} />
    </label>;
  }

  return <fieldset className="ai-config-section" aria-labelledby={prefix + '-title'} disabled={disabled}>
    <h3 id={prefix + '-title'}>{title}</h3>
    <label className="teacher-ai-connection-toggle">
      <span>Utiliser mes réglages pour cette catégorie</span>
      <Switch checked={value.enabled} onChange={event => onChange({ ...value, enabled: event.target.checked })} />
    </label>
    <p className="teacher-ai-description">{value.enabled
      ? 'Vos réglages personnels prennent le dessus. Ils restent actifs même en mode simple.'
      : 'Vous pouvez préparer ces réglages sans changer la méthode actuellement active.'}</p>
    <Field label="Méthode de correction" htmlFor={prefix + '-strategy'}>
      <DesignSystemSelect id={prefix + '-strategy'} value={value.strategy} onChange={event => {
        const strategy = event.target.value;
        if (inOptions<ExecutionStrategy>(personalStrategies[category], strategy)) onChange({ ...value, strategy });
      }}>
        {personalStrategies[category].map(item => <option key={item} value={item}>{methodNames[item]}</option>)}
      </DesignSystemSelect>
    </Field>
    {generative && <>
      {toggle('thinking', 'Activer le raisonnement (Thinking)')}
      {value.parameters.thinking && option('reasoning', 'Niveau de raisonnement', ['on', 'low', 'medium', 'high'] as const,
        value.parameters.reasoningEffort, next => setParameter('reasoningEffort', next), true)}
      {toggle('detailedJustifications', 'Justifications détaillées')}
      {!diagram && <>
        {option('concurrency', 'Critères analysés en parallèle', criterionLevels, value.concurrency === 'auto' ? 1 : value.concurrency,
          concurrency => { if (concurrency) onChange({ ...value, concurrency }); })}
        {toggle('sharedContext', 'Contexte mère partagé (LM Studio Responses local)', false, !canShareTextContext && !value.parameters.sharedContext)}
        <p className="teacher-ai-description">Le nombre est un maximum par copie.
          {canShareTextContext ? ' Le contexte mère envoie la transcription commune une seule fois.'
            : ' Pour partager le contexte, configurez l’adresse locale du serveur avec /v1/responses.'}</p>
      </>}
      {diagram && <>
        {option('concurrency', 'Parallélisme', [...criterionLevels, 'auto'] as const, value.concurrency,
          concurrency => { if (concurrency) onChange({ ...value, concurrency }); })}
        {option('scheduling', 'Ordonnancement des appels', ['continuous', 'synchronized-waves'] as const, value.scheduling,
          scheduling => { if (scheduling) onChange({ ...value, scheduling }); })}
        {option('granularity', 'Granularité', ['auto', 'criterion', 'subcriterion'] as const, value.granularity,
          granularity => { if (granularity) onChange({ ...value, granularity }); })}
        {((!hybrid && !value.parameters.sharedContext) || value.parameters.criterionByCriterion === false) &&
          toggle('criterionByCriterion', 'Appels par critère ou sous-critère', true)}
        {toggle('smartZoom', 'Zoom intelligent')}
        {(value.strategy !== 'hybrid-logprobs' || value.parameters.sharedContext) &&
          toggle('sharedContext', 'Contexte mère partagé (Responses local)')}
        {option('prefix', 'Réutilisation du préfixe multimodal', ['parallel', 'first-useful', 'sequential'] as const,
          value.parameters.prefixMode, next => setParameter('prefixMode', next), true)}
      </>}
    </>}
    <details className="ai-config-experts">
      <summary>Paramètres fins</summary>
      {generative && <>
        <div className="teacher-ai-expert-fields">
          {(['contextLength', 'outputTokens', 'temperature', 'topP', 'topK'] as const).map(numeric)}
        </div>
        {toggle('omitReasoningParameter', 'Ne pas envoyer le paramètre de raisonnement')}
      </>}
      {diagram && <>
        {value.parameters.smartZoom && <>
          <div className="teacher-ai-expert-fields">
            {(['zoomBudget', 'smartZoomCopyBudget', 'smartZoomRejections'] as const).map(numeric)}
            {option('inspection', 'Parallélisme des inspections', [1, 2, 4, 8] as const,
              value.parameters.inspectionConcurrency, next => setParameter('inspectionConcurrency', next), true)}
          </div>
          {toggle('historicalZoom', 'Conserver les zooms précédents')}
        </>}
        {toggle('independentDiagramContext', 'Contexte indépendant pour les schémas')}
        {toggle('reviewDiagramFacts', 'Vérifier les faits observés sur les schémas')}
      </>}
      {!diagram && value.strategy !== 'visual-decision' && <div className="teacher-ai-expert-fields">
        {option('reader-prompt', 'Type de lecture', ['auto', 'ocr', 'general'] as const,
          value.parameters.transcriptionPromptMode, next => setParameter('transcriptionPromptMode', next), true)}
        {option('reader-penalty', 'Type de pénalité (lecture)', ['none', 'frequency_penalty', 'repeat_penalty'] as const,
          value.parameters.transcriptionPenaltyParameter, next => setParameter('transcriptionPenaltyParameter', next), true)}
        {(['transcriptionTokenLimit', 'transcriptionRepeatPenalty', 'transcriptionFrequencyPenalty'] as const).map(numeric)}
      </div>}
    </details>
  </fieldset>;
}
