import { supportsSharedResponsesContext } from '../../domain/sharedResponsesContext.ts';
import { ConfigurationToggle as Toggle } from './ConfigurationToggle.tsx';
import { useState, type ReactNode } from 'react';
import type { AiModelConfiguration, AiModelOption } from '../../domain/aiModelProfiles.ts';
import type { AiTransport } from '../../domain/lmStudioTransport.ts';
import { compatibilityPatch, configurationCompatibility, isRestricted, reasoningOptions, type ConfigurationPath } from '../../domain/aiConfigurationCompatibility.ts';
import { aiPresets, buildAiPreset, type AiPreset } from '../../domain/aiConfigurationPresets.ts';
import { recommendAiConfiguration } from '../../domain/aiConfigurationRecommendation.ts';
import { AiConnectionFields } from './AiConnectionFields.tsx';
import { AiModelExpertFields, AiModelRoleFields, type ReasoningMode } from './AiModelRoleFields.tsx';
import { AiTranscriptionFields } from './AiTranscriptionFields.tsx';
import { StatusNotice, type StatusTone } from '../design-system/index.ts';
import { criterionLevels } from '../../domain/criterionConcurrency.ts';
import {
  configurationPresentation, correctionChoices, effectiveConfiguration, granularityLabels, methodSelection, prefixLabels, requestedConfiguration,
  type CorrectionChoice, type GranularityChoice,
} from './aiConfigurationPresentation.ts';
import './AiConfigurationFields.css';

interface Props {
  prefix: 'ai' | 'evaluation';
  configuration: AiModelConfiguration;
  models: AiModelOption[];
  profileName?: string;
  savedConfiguration?: AiModelConfiguration;
  path?: ConfigurationPath;
  criterionCount?: number;
  sharedContextVerified?: boolean;
  observed?: Record<string, string>;
  profileFields: ReactNode;
  expertFields?: ReactNode;
  offerLaboratoryContext?: boolean;
  offerScheduling?: boolean;
  hybridLogprobsThreshold?: number;
  disabled: boolean;
  connecting: boolean;
  connectionMessage: string;
  connectionTone: StatusTone;
  onChange: (patch: Partial<AiModelConfiguration>) => void;
  onReasoning: (mode: ReasoningMode) => void;
  onTransport: (transport: AiTransport) => void;
  onEndpoint: (value: string) => void;
  onApiKey: (value: string) => void;
  onConnect: () => void;
  onCancel: () => void;
}

function Choices<T extends string | number>({ name, label, options, value, onChange, disabled, cards }: {
  name: string;
  label: string;
  options: readonly { value: T; label: string; description?: string; disabled?: boolean }[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  cards?: boolean;
}) {
  return <fieldset className="ai-config-choices" disabled={disabled}>
    <legend>{label}</legend>
    <div className={cards ? 'ai-config-cards' : 'ai-config-buttons'}>
      {options.map(option => <label className="ai-config-choice" key={option.value}>
        <input type="radio" name={name} value={option.value} checked={value === option.value}
          disabled={option.disabled} aria-label={option.label}
          aria-describedby={option.description ? name + '-' + option.value + '-help' : undefined}
          onChange={() => onChange(option.value)} />
        <span><strong>{option.label}</strong>{option.description && <small id={name + '-' + option.value + '-help'}>{option.description}</small>}</span>
      </label>)}
    </div>
  </fieldset>;
}


const prefixModes = Object.keys(prefixLabels) as (keyof typeof prefixLabels)[];
const granularities = Object.keys(granularityLabels) as GranularityChoice[];

export function AiConfigurationFields(props: Props) {
  const { prefix, configuration, models } = props;
  const path = props.path ?? 'evaluation';
  const compatibilityContext = { path, models, allowLabPreset: props.offerLaboratoryContext, sharedContextVerified: props.sharedContextVerified };
  const compatibility = configurationCompatibility(configuration, compatibilityContext);
  // A profile can configure a later assignment of a different kind.
  const profileCompatibility = path === 'copy' || path === 'diagram'
    ? configurationCompatibility(configuration, { ...compatibilityContext, path: 'evaluation' }) : compatibility;
  const recommendation = recommendAiConfiguration(configuration, compatibilityContext, props.criterionCount);
  const [applied, setApplied] = useState<{ preset: AiPreset; expected: Partial<AiModelConfiguration>; adaptations: string[]; profileName?: string }>();
  const [copyStatus, setCopyStatus] = useState('');
  const selected = applied && applied.profileName === props.profileName &&
    (Object.keys(applied.expected) as (keyof AiModelConfiguration)[]).every(key => configuration[key] === applied.expected[key]) ? applied : undefined;
  const onChange: Props['onChange'] = patch => { setApplied(undefined); props.onChange(patch); };
  const onReasoning: Props['onReasoning'] = mode => { setApplied(undefined); props.onReasoning(mode); };
  const manualTransport: Props['onTransport'] = transport => { setApplied(undefined); props.onTransport(transport); };
  const disabled = props.disabled || props.connecting;
  const { method, generative, hybrid, granularity, summary } =
    configurationPresentation(configuration);
  const canShare = !isRestricted(compatibility.sharedContext);
  const requested = requestedConfiguration(configuration);
  const saved = props.savedConfiguration ? requestedConfiguration(props.savedConfiguration) : undefined;
  const { execution, adaptations } = effectiveConfiguration(configuration, path, props.criterionCount);

  async function copySummary() {
    setCopyStatus('Copie du résumé…');
    const requestedRows = (rows: Record<string, string>) => Object.entries(rows)
      .filter(([label]) => label !== 'Modèle' && label !== 'Transcription')
      .map(([label, value]) => label + ' · ' + value);
    const text = [
      'Configuration enregistrée', ...(saved ? requestedRows(saved) : ['Aucun profil enregistré sélectionné.']),
      '', 'Réglages demandés', ...requestedRows(requested),
      '', 'Exécution prévue', ...requestedRows(execution), ...adaptations,
      ...(props.observed ? ['', 'Dernière exécution observée', ...requestedRows(props.observed)] : []),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus('Résumé copié.');
    } catch { setCopyStatus('Copie impossible. Vous pouvez sélectionner le texte du résumé.'); }
  }

  function resolveOption(option: typeof compatibility.sharedContext) {
    if (option.resolution === 'responses') manualTransport('lmstudio-responses');
    else if (option.resolution) onChange(compatibilityPatch(option.resolution));
  }
  const resolutionLabels = {
    responses: 'Utiliser Responses sur ce serveur',
    split: 'Activer le découpage par critère',
    independent: 'Utiliser des requêtes indépendantes',
    generative: 'Choisir la méthode générative',
  };
  const { mode: reasoning, enabledModes, canDisable } = reasoningOptions(configuration, models);
  const thinking = reasoning !== 'off' && reasoning !== 'default';
  const thinkingMode = enabledModes.find(mode => mode === configuration.analysisReasoningEffort)
    ?? enabledModes.find(mode => mode === 'medium') ?? enabledModes[0];
  const context = configuration.multimodalPrefixMode;
  const modelProps = { prefix, configuration, models, disabled, onChange };

  return <div className="ai-config"><div className="ai-config-layout">
    <section className="ai-config-section">
      <h3>Modèle et connexion</h3>
      {props.profileFields}
      <AiConnectionFields {...props} {...configuration} disabled={disabled} onTransport={manualTransport}
        onEndpoint={value => { setApplied(undefined); props.onEndpoint(value); }}
        onApiKey={value => { setApplied(undefined); props.onApiKey(value); }} />
      {props.connectionMessage
        ? <StatusNotice tone={props.connectionTone}>{props.connectionMessage}</StatusNotice>
        : <p className="hint" role="status">{props.connecting ? 'Interrogation du serveur IA…' : 'Connexion non vérifiée'}</p>}
      <AiModelRoleFields {...modelProps} />
      <AiTranscriptionFields {...modelProps} section="model" />
    </section>

    <section className="ai-config-section" aria-label="Préréglages IA">
      <h3>Préréglages</h3>
      <p className="hint">Choisissez un point de départ, puis ajustez les réglages ci-dessous. Enregistrez explicitement le profil pour mettre à jour sa configuration.</p>
      <div className="ai-config-presets">
        {(Object.keys(aiPresets) as AiPreset[]).map(preset => {
          const { patch, adaptations, eligibility } = buildAiPreset(preset, configuration, compatibilityContext);
          const blocked = eligibility && isRestricted(eligibility);
          const title = aiPresets[preset].label;
          return <div className="ai-config-preset" key={preset}>
            <button type="button" className="secondary-button" aria-label={preset === 'custom' ? title : 'Appliquer ' + title}
              aria-pressed={(selected?.preset ?? 'custom') === preset} disabled={disabled || blocked}
              aria-describedby={prefix + '-preset-' + preset}
              onClick={() => {
                if (preset !== 'custom') props.onChange(patch);
                setApplied({ preset, expected: patch, adaptations, profileName: props.profileName });
              }}>{title}</button>
            <small id={prefix + '-preset-' + preset}>{aiPresets[preset].description} {eligibility?.explanation}</small>
            {blocked && eligibility.resolution === 'responses' && <button className="secondary-button" type="button"
              disabled={disabled} onClick={() => resolveOption(eligibility)}>{resolutionLabels.responses}</button>}
          </div>;
        })}
      </div>
      <p className="hint" role="status">{selected && selected.preset !== 'custom'
        ? aiPresets[selected.preset].label + ' appliquée aux réglages courants. ' + selected.adaptations.join(' ') : 'Réglages personnalisés.'}</p>
      <p className="hint"><strong>{recommendation.source}</strong> · {recommendation.text} {recommendation.scope}</p>
      {recommendation.level && <button type="button" className="secondary-button" disabled={disabled}
        onClick={() => onChange({ criterionConcurrency: recommendation.level })}>Appliquer ×{recommendation.level} mesuré</button>}
    </section>

    <section className="ai-config-section">
      <Choices name={prefix + '-correction-method'} label="Méthode de correction" cards disabled={disabled} value={method}
        options={(Object.keys(correctionChoices) as CorrectionChoice[]).map(value => {
          const option = compatibility.methods[value];
          const unavailable = isRestricted(profileCompatibility.methods[value]);
          return { value, ...correctionChoices[value], disabled: unavailable && value !== method,
            description: correctionChoices[value].description + (option.status === 'available' ? '' : ' ' + option.explanation) };
        })} onChange={value => onChange(methodSelection(configuration, value))} />

      <Choices name={prefix + '-diagram-granularity'} label="Granularité" value={granularity}
        disabled={disabled || !generative || method === 'hybrid-choice'}
        options={granularities.map(value => ({ value, label: granularityLabels[value], disabled: value === 'global' && hybrid }))}
        onChange={value => onChange(value === 'global' ? { criterionByCriterion: false }
          : { criterionByCriterion: true, diagramGranularity: value })} />
      <p className="hint">{method === 'hybrid-choice' ? 'Le mode hybride décisionnel travaille par sous-critère.'
        : method === 'hybrid-logprobs' ? 'Le mode hybride logprobs requiert un découpage.'
        : compatibility.granularity.explanation}</p>
    </section>

    <section className="ai-config-section">
      <h3>Performances</h3>
      <Choices name={prefix + '-diagram-concurrency'} label="Parallélisme des schémas"
        value={configuration.criterionConcurrency ?? 1} disabled={disabled || isRestricted(profileCompatibility.parallel)}
        options={[...criterionLevels.map(value => ({ value, label: '×' + value })), { value: 'auto' as const, label: 'Auto' }]}
        onChange={criterionConcurrency => onChange({ criterionConcurrency })} />
      {props.offerScheduling !== false && <Choices<NonNullable<AiModelConfiguration['callScheduling']>> name={prefix + '-call-scheduling'} label="Ordonnancement des appels IA"
        value={configuration.callScheduling ?? 'continuous'} disabled={disabled || !generative}
        options={[
          { value: 'continuous', label: 'Continu', description: 'Une nouvelle requête démarre dès qu’une place se libère.' },
          { value: 'synchronized-waves', label: 'Vagues synchronisées (expérimental)',
            description: 'Les appels suivent l’ordre du barème. La vague suivante attend la requête la plus longue.' },
        ]} onChange={callScheduling => onChange({ callScheduling })} />}
      {props.offerScheduling !== false && <Toggle id={prefix + '-local-shared-responses'} label="Contexte mère en correction de schémas"
        checked={configuration.sharedResponsesCorrection === true}
        disabled={disabled || !configuration.sharedResponsesCorrection &&
          (!generative || !supportsSharedResponsesContext(configuration) || method === 'hybrid-logprobs' || granularity === 'global')}
        description="Expérimental sur Responses local. L’image de la copie est conservée dans un contexte côté serveur pour ses seuls appels liés."
        onChange={sharedResponsesCorrection => onChange({ sharedResponsesCorrection })} />}
      <p className="hint">{compatibility.parallel.explanation} Auto utilise les mesures du laboratoire.</p>
      {compatibility.parallel.resolution && <button type="button" className="secondary-button" disabled={disabled}
        onClick={() => resolveOption(compatibility.parallel)}>{resolutionLabels[compatibility.parallel.resolution]}</button>}
      <Toggle id={prefix + '-smart-zoom'} label="Zoom intelligent" checked={configuration.smartZoom === true}
        state={isRestricted(profileCompatibility.zoom) ? 'Indisponible' : summary.Zoom}
        disabled={disabled || isRestricted(profileCompatibility.zoom)} description={compatibility.zoom.explanation}
        onChange={smartZoom => onChange({ smartZoom })} />
      <Toggle id={prefix + '-thinking'} label="Thinking" checked={generative && thinking} state={summary.Thinking}
        disabled={disabled || !generative || (thinking ? !canDisable : !thinkingMode)}
        description={compatibility.thinking.explanation}
        onChange={enabled => { if (!enabled) onReasoning('off'); else if (thinkingMode) onReasoning(thinkingMode); }} />
      <Toggle id={prefix + '-detailed-justifications'} label="Justifications détaillées" checked={configuration.detailedJustifications === true}
        disabled={disabled || !generative} description="Demande une explication plus précise du lien entre les points proposés et les preuves observées."
        onChange={detailedJustifications => onChange({ detailedJustifications })} />
      {generative && reasoning === 'default' && canDisable &&
        <button type="button" className="secondary-button ai-config-thinking-off" disabled={disabled}
          onClick={() => onReasoning('off')}>Désactiver Thinking</button>}
    </section>

    <section className="ai-config-section">
      <h3>Gestion du contexte</h3>
      <Toggle id={prefix + '-prefix-enabled'} label="Préfixe multimodal expérimental" checked={generative && Boolean(context)}
        state={generative ? undefined : 'Non applicable'} disabled={disabled || isRestricted(profileCompatibility.prefix)}
        description={compatibility.prefix.explanation}
        onChange={enabled => onChange({ multimodalPrefixMode: enabled ? 'parallel' : undefined })} />
      <Choices name={prefix + '-context'} label="Stratégie de contexte pour les schémas" disabled={disabled || isRestricted(profileCompatibility.prefix)}
        value={context ?? 'independent'} options={[{ value: 'independent', label: 'Requêtes indépendantes' }, ...prefixModes.map(value => ({ value, label: prefixLabels[value] }))]}
        onChange={value => onChange({ multimodalPrefixMode: value === 'independent' ? undefined : value })} />
      {props.offerLaboratoryContext
        ? <Toggle id={prefix + '-shared-responses'} label="Contexte mère partagé" checked={configuration.sharedResponsesLab === true}
          state={canShare ? (configuration.sharedResponsesLab ? 'Présélectionné au laboratoire' : 'Expérimental') : 'Indisponible'}
          disabled={disabled || !canShare}
          description={compatibility.sharedContext.explanation}
          onChange={sharedResponsesLab => onChange({ sharedResponsesLab })} />
        : <p className="hint">{compatibility.sharedContext.explanation}</p>}
      {props.offerLaboratoryContext && compatibility.sharedContext.resolution && <button type="button" className="secondary-button" disabled={disabled}
        onClick={() => resolveOption(compatibility.sharedContext)}>{resolutionLabels[compatibility.sharedContext.resolution]}</button>}
      {props.offerLaboratoryContext && !canShare && configuration.sharedResponsesLab &&
        <button type="button" className="secondary-button" disabled={disabled}
          onClick={() => onChange({ sharedResponsesLab: false })}>Retirer le contexte mère demandé</button>}
    </section>

    <details className="ai-model-advanced ai-config-experts">
      <summary>Paramètres experts</summary>
      <AiModelExpertFields {...modelProps} onReasoning={onReasoning} />
      <AiTranscriptionFields {...modelProps} section="parameters" />
      {method === 'hybrid-logprobs' && props.hybridLogprobsThreshold !== undefined && <p className="hint">
        Seuil expérimental pour proposer un attendu comme présent à confirmer · {new Intl.NumberFormat('fr', { style: 'percent' }).format(props.hybridLogprobsThreshold)}
      </p>}
      {props.expertFields}
    </details>

    <section className="ai-config-section ai-config-summary" aria-label="Résumé de la configuration IA">
      <h3>Résumé de la configuration</h3>
      <p className="hint">Exécution prévue</p>
      <dl>
        <div><dt>Profil</dt><dd>{props.profileName || 'Configuration actuelle'}</dd></div>
        {Object.entries(execution).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        {props.offerLaboratoryContext && configuration.sharedResponsesLab && !execution['Contexte mère'] &&
          <div><dt>Contexte mère</dt><dd>{canShare ? 'Présélectionné au laboratoire' : 'Incompatible'}</dd></div>}
      </dl>
      {[...adaptations, ...(selected?.adaptations ?? [])].map(text => <p key={text} className="hint">{text}</p>)}
      <details className="ai-config-summary-details">
        <summary>Comparer et copier les réglages</summary>
        <details><summary>Réglages demandés</summary>
          <dl>{Object.entries(requested).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        </details>
        <details><summary>Configuration enregistrée</summary>
          {saved ? <dl>{Object.entries(saved).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
            : <p>Aucun profil enregistré sélectionné.</p>}
        </details>
        {props.observed && <details><summary>Dernière exécution observée</summary>
          <dl>{Object.entries(props.observed).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        </details>}
        <button type="button" className="secondary-button" disabled={copyStatus === 'Copie du résumé…'}
          onClick={() => void copySummary()}>Copier le résumé</button>
        <p className="hint" role="status">{copyStatus}</p>
      </details>
    </section>
  </div></div>;
}
