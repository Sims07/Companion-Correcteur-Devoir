import './AiModelRoleFields.css';
import { useState } from 'react';
import type { AiModelConfiguration, AiModelOption, AnalysisReasoningEffort } from '../../domain/aiModelProfiles.ts';
import { aiModelRoles } from '../../domain/aiModelProfiles.ts';
import { configurationPresentation } from './aiConfigurationPresentation.ts';
import { isVisualDecisionModel } from '../../domain/decisionModelCapabilities.ts';
import { DesignSystemSelect } from './DesignSystemSelect.tsx';
import { StatusNotice } from '../design-system/index.ts';

interface Props {
  prefix: 'ai' | 'evaluation';
  models: AiModelOption[];
  configuration: AiModelConfiguration;
  disabled?: boolean;
  onChange: (patch: Partial<AiModelConfiguration>) => void;
}

export type ReasoningMode = 'default' | 'off' | AnalysisReasoningEffort;

export function AiModelRoleFields({ prefix, models, configuration, disabled, onChange }: Props) {
  const { generativeModel, decisionModel } = aiModelRoles(configuration);
  const { apiCompatible, correctionMethod: method } = configuration;
  const [manualModels, setManualModels] = useState<Record<string, boolean>>({});
  const generativeId = prefix === 'ai' ? 'ollama-analysis-model' : 'evaluation-analysis-model';
  function modelField(id: string, label: string, value: string, onChange: (value: string) => void, hint: string) {
    const choices = Array.from(new Set([value, ...models.filter(model => model.decision === undefined || model.decision === (id !== generativeId)).map(model => model.name)].filter(Boolean)));
    const canToggleManual = apiCompatible && models.length > 0;
    const manualModel = manualModels[id] === true;
    return <div className="evaluation-config-field">
      <label className="field-label" htmlFor={id}>{label}</label>
      {models.length > 0 && !(canToggleManual && manualModel)
        ? <DesignSystemSelect id={id} value={value} disabled={disabled} onChange={event => onChange(event.target.value)}>
          <option value="">Choisir un modèle</option>
          {choices.map(model => {
            const label = models.find(item => item.name === model)?.label;
            return <option key={model} value={model}>{label && label !== model ? label + ' · ' : ''}{model}</option>;
          })}
        </DesignSystemSelect>
        : <input id={id} value={value} disabled={disabled} onChange={event => onChange(event.target.value)} placeholder={label.startsWith('Modèle génératif') ? 'Ex. qwen3.5:4b' : 'Ex. tev1:4b'} />}
      {canToggleManual && <button type="button" className="secondary-button" disabled={disabled}
        onClick={() => setManualModels(current => ({ ...current, [id]: !manualModel }))}>{id === generativeId ? (manualModel ? 'Afficher les modèles détectés' : 'Saisir un identifiant') : (manualModel ? 'Afficher les décisionnels détectés' : 'Saisir un identifiant décisionnel')}</button>}
      {id !== generativeId && models.length === 0 && <p className="hint">Aucun catalogue détecté. Testez la connexion pour actualiser les modèles ; vous pouvez aussi saisir un identifiant manuellement.</p>}
      <p className="hint">{hint}</p>
    </div>;
  }
  const decision = method !== 'generative';
  const selectedModel = models.find(model => model.name === generativeModel);
  const decisionFields = <>
    {modelField(`${prefix}-decision-model`, 'Modèle décisionnel', decisionModel, value => onChange({ decisionModel: value }),
      'Évalue les attendus avec System One. Le modèle génératif sert aussi à préparer les barèmes.')}
    {models.length > 0 && decisionModel && !models.some(model => model.name === decisionModel) && <StatusNotice tone="warning">Identifiant mémorisé absent du catalogue détecté.</StatusNotice>}
    {models.find(model => model.name === decisionModel)?.decisionInferred && <StatusNotice tone="warning">Modèle décisionnel identifié par son nom, mais non confirmé par le catalogue natif. La compatibilité System One doit être vérifiée sur le serveur local.</StatusNotice>}
    {decision && !decisionModel.trim() && <StatusNotice tone="warning">Choisissez un modèle décisionnel pour cette méthode.</StatusNotice>}
    {method === 'visual-decision' && !(models.find(model => model.name === decisionModel)?.vision ?? isVisualDecisionModel(decisionModel)) &&
      <StatusNotice tone="warning">Ce modèle n’est pas reconnu comme compatible avec les images System One. Choisissez un modèle compatible ou utilisez le mode décisionnel sur texte.</StatusNotice>}
  </>;
  return <>
    {modelField(generativeId, 'Modèle génératif', generativeModel, value => onChange({ generativeModel: value }),
      'Prépare les barèmes et peut corriger les copies. Choisissez un modèle avec vision pour lire aussi les images, ou configurez une lecture distincte.')}
    {selectedModel?.decision === true && <StatusNotice tone="warning">Ce modèle est identifié comme décisionnel. Choisissez-le dans le champ décisionnel plutôt que génératif.</StatusNotice>}
    {models.length > 0 && generativeModel && !selectedModel && <p className="hint">Ce modèle est absent du catalogue détecté.</p>}
    {selectedModel && (selectedModel.vision !== undefined || selectedModel.tools !== undefined) &&
      <p className="hint" role="status">LM Studio indique {[selectedModel.vision === undefined ? '' : selectedModel.vision ? 'vision prise en charge' : 'vision indisponible',
        selectedModel.tools === undefined ? '' : selectedModel.tools ? 'modèle entraîné aux appels d’outils' : 'modèle sans entraînement aux appels d’outils'].filter(Boolean).join(' · ')}.</p>}
    {decision ? decisionFields : <details className="ai-model-advanced">
      <summary>Modèle décisionnel (facultatif)</summary>
      {decisionFields}
    </details>}
  </>;
}

export function reasoningOptions(configuration: AiModelConfiguration, models: AiModelOption[]) {
  const { transport, zoom, reasoningDefault } = configurationPresentation(configuration);
  const { apiCompatible, analysisThinking, analysisReasoningEffort } = configuration;
  const mode: ReasoningMode = reasoningDefault ? 'default'
    : analysisThinking ? apiCompatible ? analysisReasoningEffort ?? 'medium' : 'on' : 'off';
  const nativeOptions = transport === 'lmstudio-chat' && !zoom
    ? models.find(model => model.name === aiModelRoles(configuration).generativeModel)?.reasoningOptions : undefined;
  const enabledModes = (['on', 'low', 'medium', 'high'] as const).filter(effort =>
    effort === 'on' ? !apiCompatible || nativeOptions?.includes(effort) || mode === effort
      : apiCompatible && (!nativeOptions || nativeOptions.includes(effort) || mode === effort));
  return { mode, enabledModes, canDisable: !nativeOptions || nativeOptions.includes('off') || mode === 'off' };
}

export function AiModelExpertFields({ prefix, models, configuration, disabled, onChange, onReasoning }: Props & {
  onReasoning: (mode: ReasoningMode) => void;
}) {
  const { apiCompatible } = configuration;
  const { generative, zoom, transport } = configurationPresentation(configuration);
  const { mode, enabledModes, canDisable } = reasoningOptions(configuration, models);
  const effortLabels = { on: 'Activé', low: 'Faible', medium: 'Moyen', high: 'Élevé' };
  return <>
    <div className="evaluation-config-field">
      <label className="field-label" htmlFor={prefix + '-reasoning'}>Raisonnement</label>
      <DesignSystemSelect id={prefix + '-reasoning'} value={mode} disabled={disabled}
        onChange={event => onReasoning(event.target.value as ReasoningMode)}>
        {apiCompatible && <option value="default">Par défaut du modèle</option>}
        {canDisable && <option value="off">Désactivé</option>}
        {enabledModes.map(effort => <option key={effort} value={effort}>{effortLabels[effort]}</option>)}
      </DesignSystemSelect>
      {transport === 'lmstudio-responses' && <p className="hint">Le mode « Désactivé » transmet reasoning.effort = none à LM Studio Responses. « Par défaut du modèle » laisse le fournisseur choisir.</p>}
    </div>
    {zoom && <div className="evaluation-config-field">
        <label className="field-label" htmlFor={prefix + '-zoom-budget'}>Zooms maximum par critère</label>
        <DesignSystemSelect id={prefix + '-zoom-budget'} value={String(configuration.smartZoomBudget ?? 2)} disabled={disabled}
          onChange={event => onChange({ smartZoomBudget: Number(event.target.value) })}>
          {Array.from({ length: 10 }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n}{n === 2 ? ' (par défaut en parallèle)' : ''}</option>)}
        </DesignSystemSelect>
        <label htmlFor={prefix + '-smartZoomCopyBudget'}>Zooms maximum par copie</label>
        <input id={prefix + '-smartZoomCopyBudget'} type="number" min={1} max={100} disabled={disabled}
          value={configuration.smartZoomCopyBudget ?? 12} onChange={event => {
            const n = event.currentTarget.valueAsNumber;
            if (Number.isInteger(n) && n >= 1 && n <= 100) onChange({ smartZoomCopyBudget: n });
          }} />
        <label htmlFor={prefix + '-smartZoomRejections'}>Rejets maximum par sous-critère</label>
        <input id={prefix + '-smartZoomRejections'} type="number" min={1} max={10} disabled={disabled}
          value={configuration.smartZoomRejections ?? 2} onChange={event => {
            const n = event.currentTarget.valueAsNumber;
            if (Number.isInteger(n) && n >= 1 && n <= 10) onChange({ smartZoomRejections: n });
          }} />
        <label htmlFor={prefix + '-inspection-workers'}>Inspections simultanées</label>
        <DesignSystemSelect id={prefix + '-inspection-workers'} disabled={disabled} value={String(configuration.inspectionConcurrency ?? 2)}
          onChange={event => onChange({ inspectionConcurrency: Number(event.target.value) as 1 | 2 | 4 | 8 })}>
          {[1, 2, 4, 8].map(n => <option key={n} value={n}>{n}</option>)}
        </DesignSystemSelect>
        <p className="hint">Les recadrages invalides ou répétés disposent d’un budget distinct. Un dernier tour sans outil permet au modèle de conclure.</p>
      </div>}
      {transport === 'lmstudio-chat' && <div className="evaluation-config-field">
        <label className="field-label" htmlFor={`${prefix}-context-length`}>Contexte LM Studio Chat (tokens, facultatif)</label>
        <input id={`${prefix}-context-length`} type="number" min="1" step="1" disabled={disabled}
          value={configuration.contextLength ?? ''} placeholder="Automatique (serveur)"
          aria-describedby={`${prefix}-context-length-help`} onChange={(event) => {
            if (!event.currentTarget.value) onChange({ contextLength: undefined });
            else if (Number.isSafeInteger(event.currentTarget.valueAsNumber) && event.currentTarget.valueAsNumber > 0) onChange({ contextLength: event.currentTarget.valueAsNumber });
          }} />
        <small id={`${prefix}-context-length-help`}>Vide : aucun context_length envoyé, LM Studio choisit. Un modèle MLX peut nécessiter au minimum 16 384 tokens ; définir ce seuil ne garantit pas que la mémoire disponible suffise. S’applique uniquement aux appels /api/v1/chat. Attention : un bug signalé de MLX/Bionic peut ignorer la valeur demandée et appliquer AutoFit malgré tout. En cas d’échec, essayez GGUF/llama.cpp ou une variante moins gourmande.</small>
      </div>}
      {apiCompatible && generative && <div className="evaluation-config-field">
        <label className="field-label" htmlFor={prefix + '-grading-output'}>Plafond de sortie par correction (tokens)</label>
        <input id={prefix + '-grading-output'} type="number" min="1" step="1" disabled={disabled}
          placeholder="Automatique" value={configuration.gradingOutputTokens ?? ''}
          aria-describedby={prefix + '-grading-output-help'} onChange={event => {
            const value = event.target.valueAsNumber;
            if (!event.target.value) onChange({ gradingOutputTokens: undefined });
            else if (Number.isSafeInteger(value) && value > 0) onChange({ gradingOutputTokens: value });
          }} />
        <small id={prefix + '-grading-output-help'}>Budget par appel pour la réflexion et la réponse finale, dès le premier essai. Laissez vide pour le calcul automatique. Les images et le barème occupent aussi une partie du contexte chargé dans LM Studio.</small>
      </div>}
      {generative && <div className="evaluation-config-field">
        <h4>Échantillonnage de l’analyse</h4>
        <p className="hint">Laissez les champs vides pour ne rien envoyer et conserver les valeurs du modèle. Ces options concernent les corrections et radars, pas la lecture OCR.</p>
        <label className="field-label" htmlFor={prefix + '-temperature'}>Température</label>
        <input id={prefix + '-temperature'} type="number" min="0" max="2" step="0.05" placeholder="Défaut du modèle"
          disabled={disabled} value={configuration.analysisTemperature ?? ''} onChange={event => {
            if (event.target.value === '') onChange({ analysisTemperature: undefined });
            else if (Number.isFinite(event.target.valueAsNumber) && event.target.valueAsNumber >= 0 && event.target.valueAsNumber <= 2)
              onChange({ analysisTemperature: event.target.valueAsNumber });
          }} />
        <label className="field-label" htmlFor={prefix + '-top-p'}>Top-p (0–1)</label>
        <input id={prefix + '-top-p'} type="number" min="0.01" max="1" step="0.01" placeholder="Défaut du modèle"
          disabled={disabled} value={configuration.analysisTopP ?? ''} onChange={event => {
            if (event.target.value === '') onChange({ analysisTopP: undefined });
            else if (Number.isFinite(event.target.valueAsNumber) && event.target.valueAsNumber > 0 && event.target.valueAsNumber <= 1)
              onChange({ analysisTopP: event.target.valueAsNumber });
          }} />
        {(transport === 'ollama' || (transport === 'lmstudio-chat' && !zoom)) && <>
        <label className="field-label" htmlFor={prefix + '-top-k'}>Top-k (entier)</label>
        <input id={prefix + '-top-k'} type="number" min="1" max="1000" step="1" placeholder="Défaut du modèle"
          disabled={disabled} value={configuration.analysisTopK ?? ''} onChange={event => {
            if (event.target.value === '') onChange({ analysisTopK: undefined });
            else if (Number.isSafeInteger(event.target.valueAsNumber) && event.target.valueAsNumber >= 1 && event.target.valueAsNumber <= 1000)
              onChange({ analysisTopK: event.target.valueAsNumber });
          }} />
        </>}
      </div>}
  </>;
}
