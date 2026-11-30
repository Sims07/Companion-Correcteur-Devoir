import type { ReactNode } from 'react';
import type { AiModelConfiguration, AiModelOption } from '../../domain/aiModelProfiles.ts';
import type { AiTransport } from '../../domain/lmStudioTransport.ts';
import { supportsSharedResponsesContext } from '../../domain/sharedResponsesContext.ts';
import { AiConnectionFields } from './AiConnectionFields.tsx';
import { AiModelExpertFields, AiModelRoleFields, reasoningOptions, type ReasoningMode } from './AiModelRoleFields.tsx';
import { AiTranscriptionFields } from './AiTranscriptionFields.tsx';
import { StatusNotice, type StatusTone } from '../design-system/index.ts';
import { criterionLevels } from '../../domain/criterionConcurrency.ts';
import {
  configurationPresentation, correctionChoices, granularityLabels, methodSelection, prefixLabels,
  type CorrectionChoice, type GranularityChoice,
} from './aiConfigurationPresentation.ts';
import './AiConfigurationFields.css';

interface Props {
  prefix: 'ai' | 'evaluation';
  configuration: AiModelConfiguration;
  models: AiModelOption[];
  profileName?: string;
  profileFields: ReactNode;
  expertFields?: ReactNode;
  offerLaboratoryContext?: boolean;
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

function Toggle({ id, label, description, checked, state, disabled, onChange }: {
  id: string; label: string; description: string; checked: boolean; state?: string; disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return <label className="ai-config-toggle" htmlFor={id}>
    <input id={id} type="checkbox" role="switch" checked={checked} disabled={disabled}
      aria-label={label} aria-describedby={id + '-help'} onChange={event => onChange(event.target.checked)} />
    <span><strong>{label}</strong> <small className="ai-config-toggle-state">{state ?? (checked ? 'Activé' : 'Désactivé')}</small>
      <small id={id + '-help'}>{description}</small>
    </span>
  </label>;
}

const prefixModes = Object.keys(prefixLabels) as (keyof typeof prefixLabels)[];
const granularities = Object.keys(granularityLabels) as GranularityChoice[];

export function AiConfigurationFields(props: Props) {
  const { prefix, configuration, models, onChange, onReasoning } = props;
  const disabled = props.disabled || props.connecting;
  const { method, generative, hybrid, canUseHybrid, granularity, zoom, zoomAvailable, split, summary } =
    configurationPresentation(configuration);
  const canShare = supportsSharedResponsesContext(configuration);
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
      <AiConnectionFields {...props} {...configuration} disabled={disabled} />
      {props.connectionMessage
        ? <StatusNotice tone={props.connectionTone}>{props.connectionMessage}</StatusNotice>
        : <p className="hint" role="status">{props.connecting ? 'Interrogation du serveur IA…' : 'Connexion non vérifiée'}</p>}
      <AiModelRoleFields {...modelProps} />
      <AiTranscriptionFields {...modelProps} section="model" />
    </section>

    <section className="ai-config-section">
      <Choices name={prefix + '-correction-method'} label="Méthode de correction" cards disabled={disabled} value={method}
        options={(Object.keys(correctionChoices) as CorrectionChoice[]).map(value => {
          const needsResponses = value === 'hybrid-choice' || value === 'hybrid-logprobs';
          return { value, ...correctionChoices[value], disabled: needsResponses && !canUseHybrid && value !== method,
            description: correctionChoices[value].description + (needsResponses && !canUseHybrid ? ' Requiert un modèle et une route Responses locale.' : '') };
        })} onChange={value => onChange(methodSelection(configuration, value))} />

      <Choices name={prefix + '-diagram-granularity'} label="Granularité" value={granularity}
        disabled={disabled || !generative || method === 'hybrid-choice'}
        options={granularities.map(value => ({ value, label: granularityLabels[value], disabled: value === 'global' && hybrid }))}
        onChange={value => onChange(value === 'global' ? { criterionByCriterion: false }
          : { criterionByCriterion: true, diagramGranularity: value })} />
      <p className="hint">{method === 'hybrid-choice' ? 'Le mode hybride décisionnel travaille par sous-critère.'
        : method === 'hybrid-logprobs' ? 'Le mode hybride logprobs requiert un découpage.'
        : 'Pour les schémas, le mode automatique adapte le découpage au nombre de critères et de requêtes. Les copies transcrites utilisent le niveau critère lorsque le découpage est activé.'}</p>
    </section>

    <section className="ai-config-section">
      <h3>Performances</h3>
      <Choices name={prefix + '-diagram-concurrency'} label="Parallélisme des schémas"
        value={configuration.criterionConcurrency ?? 1} disabled={disabled || !split || context === 'sequential'}
        options={[...criterionLevels.map(value => ({ value, label: '×' + value })), { value: 'auto' as const, label: 'Auto' }]}
        onChange={criterionConcurrency => onChange({ criterionConcurrency })} />
      <p className="hint">{context === 'sequential' ? 'La stratégie de préfixe séquentielle impose une seule requête à la fois.'
        : 'Auto utilise les mesures du laboratoire. Chaque unité parallèle reçoit les images de la copie.'}</p>
      <Toggle id={prefix + '-smart-zoom'} label="Zoom intelligent" checked={zoom} state={summary.Zoom}
        disabled={disabled || !zoomAvailable} description="Permet au modèle d’examiner une zone précise de la photo d’un schéma. Disponible avec Chat natif LM Studio ou Responses."
        onChange={smartZoom => onChange({ smartZoom })} />
      <Toggle id={prefix + '-thinking'} label="Thinking" checked={generative && thinking} state={summary.Thinking}
        disabled={disabled || !generative || (thinking ? !canDisable : !thinkingMode)}
        description="Contrôle le raisonnement du modèle. Le niveau et le mode par défaut du fournisseur sont disponibles dans les paramètres experts."
        onChange={enabled => { if (!enabled) onReasoning('off'); else if (thinkingMode) onReasoning(thinkingMode); }} />
      {generative && reasoning === 'default' && canDisable &&
        <button type="button" className="secondary-button ai-config-thinking-off" disabled={disabled}
          onClick={() => onReasoning('off')}>Désactiver Thinking</button>}
    </section>

    <section className="ai-config-section">
      <h3>Gestion du contexte</h3>
      <Toggle id={prefix + '-prefix-enabled'} label="Préfixe multimodal expérimental" checked={generative && Boolean(context)}
        state={generative ? undefined : 'Non applicable'} disabled={disabled || !generative}
        description="Prépare un préfixe stable pour les demandes d’analyse d’images. La réutilisation dépend du serveur."
        onChange={enabled => onChange({ multimodalPrefixMode: enabled ? 'parallel' : undefined })} />
      <Choices name={prefix + '-context'} label="Stratégie de contexte pour les schémas" disabled={disabled || !generative}
        value={context ?? 'independent'} options={[{ value: 'independent', label: 'Requêtes indépendantes' }, ...prefixModes.map(value => ({ value, label: prefixLabels[value] }))]}
        onChange={value => onChange({ multimodalPrefixMode: value === 'independent' ? undefined : value })} />
      {props.offerLaboratoryContext
        ? <Toggle id={prefix + '-shared-responses'} label="Contexte mère partagé" checked={canShare && configuration.sharedResponsesLab === true}
          state={canShare ? undefined : configuration.sharedResponsesLab ? 'Incompatible' : 'Non applicable'}
          disabled={disabled || !canShare}
          description="Présélectionne uniquement le benchmark expérimental de schémas synthétiques sur Responses local."
          onChange={sharedResponsesLab => onChange({ sharedResponsesLab })} />
        : <p className="hint">Le contexte mère partagé est réservé au laboratoire des schémas synthétiques.</p>}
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
      <dl>
        <div><dt>Profil</dt><dd>{props.profileName || 'Configuration actuelle'}</dd></div>
        {Object.entries(summary).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        {props.offerLaboratoryContext && configuration.sharedResponsesLab &&
          <div><dt>Contexte mère</dt><dd>{canShare ? 'Présélectionné au laboratoire' : 'Incompatible'}</dd></div>}
      </dl>
    </section>
  </div></div>;
}
