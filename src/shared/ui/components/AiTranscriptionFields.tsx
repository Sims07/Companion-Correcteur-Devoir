import type { AiModelConfiguration, AiModelOption } from '../../domain/aiModelProfiles.ts';
import { DesignSystemSelect } from './DesignSystemSelect.tsx';

export function AiTranscriptionFields({ prefix, configuration, models, section, disabled, onChange }: {
  prefix: 'ai' | 'evaluation';
  configuration: AiModelConfiguration;
  models: AiModelOption[];
  section: 'model' | 'parameters';
  disabled?: boolean;
  onChange: (patch: Partial<AiModelConfiguration>) => void;
}) {
  const { visionModel } = configuration;
  const direct = configuration.correctionMethod === 'visual-decision';
  if (section === 'model' && direct) return <p className="hint">Transcription non applicable aux décisions directes sur images.</p>;
  if (section === 'model') {
    const id = prefix === 'ai' ? 'ollama-vision-model' : 'evaluation-vision-model';
    const modelIds = [...new Set([visionModel, ...models.map(model => model.name)].filter(Boolean))];
    return <div className="evaluation-config-field">
      <label className="field-label" htmlFor={id}>{prefix === 'ai' ? 'Modèle de lecture des copies' : 'Modèle de lecture des images'}</label>
      {models.length ? <DesignSystemSelect id={id} value={visionModel} disabled={disabled}
        onChange={event => onChange({ visionModel: event.target.value })}>
        <option value="">Choisir un modèle vision</option>
        {modelIds.map(value => <option key={value} value={value}>{value}</option>)}
      </DesignSystemSelect> : <input id={id} value={visionModel} disabled={disabled}
        placeholder="Ex. gemma3:4b" onChange={event => onChange({ visionModel: event.target.value })} />}
      <p className="hint">Utilisé pour transcrire les pages dans les parcours qui lisent la copie avant l’analyse.</p>
    </div>;
  }

  return <div className="evaluation-config-field">
    <h4>Transcription</h4>
    <label className="field-label" htmlFor={prefix + '-transcription-token-limit'}>Limite de tokens de transcription (maximum 2048)</label>
    <input id={prefix + '-transcription-token-limit'} disabled={disabled} type="number" min="128" max="2048" step="128" value={configuration.transcriptionTokenLimit} onChange={(event) => onChange({ transcriptionTokenLimit: Math.min(2048, Math.max(128, Number(event.target.value) || 2048)) })} />
    <p className="hint">La transcription utilise du texte brut, sans sortie JSON. La limite est plafonnée à 2048 tokens.</p>
    <label className="field-label" htmlFor={prefix + '-transcription-prompt-mode'}>Consignes de lecture</label>
    <DesignSystemSelect disabled={disabled} id={prefix + '-transcription-prompt-mode'} value={configuration.transcriptionPromptMode} onChange={(event) => onChange({ transcriptionPromptMode: event.target.value as AiModelConfiguration['transcriptionPromptMode'] })}>
      <option value="auto">Automatique selon le modèle</option><option value="ocr">OCR dédié (Text Recognition)</option><option value="general">Modèle généraliste (consignes détaillées)</option>
    </DesignSystemSelect>
    <p className="hint">En automatique, GLM-OCR et les modèles OCR dédiés utilisent « Text Recognition: » ; Qwen et Gemma reçoivent des consignes complètes avec [illisible] et conservation de l’ordre.</p>
    <label className="field-label" htmlFor={prefix + '-transcription-repeat-penalty'}>Pénalité de répétition</label>
    <input id={prefix + '-transcription-repeat-penalty'} disabled={disabled} type="number" min="1" max="2" step="0.01" value={configuration.transcriptionRepeatPenalty} onChange={(event) => onChange({ transcriptionRepeatPenalty: Math.min(2, Math.max(1, Number(event.target.value) || 1.05)) })} />
    <label className="field-label" htmlFor={prefix + '-transcription-penalty-parameter'}>Paramètre de pénalité (API compatible)</label>
    <DesignSystemSelect disabled={disabled} id={prefix + '-transcription-penalty-parameter'} value={configuration.transcriptionPenaltyParameter} onChange={(event) => onChange({ transcriptionPenaltyParameter: event.target.value as AiModelConfiguration['transcriptionPenaltyParameter'] })}>
      <option value="none">Aucune pénalité (recommandé)</option><option value="frequency_penalty">frequency_penalty (standard OpenAI)</option><option value="repeat_penalty">repeat_penalty (si pris en charge par le serveur)</option>
    </DesignSystemSelect>
    {configuration.apiCompatible && configuration.transcriptionPenaltyParameter === 'frequency_penalty' && <>
      <label className="field-label" htmlFor={prefix + '-transcription-frequency-penalty'}>Valeur frequency_penalty (API compatible)</label>
      <input id={prefix + '-transcription-frequency-penalty'} disabled={disabled} type="number" min="0" max="2" step="0.05" value={configuration.transcriptionFrequencyPenalty} onChange={(event) => onChange({ transcriptionFrequencyPenalty: Math.min(2, Math.max(0, Number(event.target.value) || 0)) })} />
      <p className="hint">Cette pénalité est différente de repeat_penalty. Pour une transcription fidèle, la valeur neutre 0 est recommandée ; n’augmentez-la que si vous avez validé son effet avec votre fournisseur.</p>
    </>}
  </div>;
}
