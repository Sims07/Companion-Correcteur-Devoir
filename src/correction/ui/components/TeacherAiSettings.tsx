import { useEffect, useState } from 'react';
import { DesignSystemSelect, StatusNotice } from '../../../shared/ui/design-system/index.ts';
import './TeacherAiSettings.css';
import { defaultTeacherAddress, standardRevision, type OperationalConfiguration, type TeacherConnection, type TeacherModel, type TeacherProvider } from '../../domain/operationalConfiguration.ts';
import type { AiModelOption } from '../../../shared/domain/aiModelProfiles.ts';

export type TeacherConnectionFeedback = {
  status: 'running' | 'success' | 'error' | 'cancelled';
  message: string;
  models?: readonly AiModelOption[];
  startedAt?: number;
};
export type TeacherConnectionId = 'primary' | 'diagram' | 'decision';

interface Props {
  configuration: OperationalConfiguration;
  feedback: Partial<Record<TeacherConnectionId, TeacherConnectionFeedback>>;
  onChange(next: OperationalConfiguration): void;
  onTest(id: TeacherConnectionId, connection: TeacherConnection): void;
  onCancel(): void;
  onAdopt?(revision: string): void;
  onRollback(): void;
  issue?: string;
  adopting: boolean;
  disabled: boolean;
}

export function TeacherAiSettings({ configuration, feedback, onChange, onTest, onCancel, onAdopt, onRollback, issue, disabled, adopting }: Props) {
  const { primary, diagram, decision, adopted } = configuration;
  const testStartedAt = Object.values(feedback).find(result => result?.status === 'running')?.startedAt;
  const connecting = testStartedAt !== undefined;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!connecting) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [connecting]);
  const testSeconds = testStartedAt === undefined ? 0 : Math.max(0, Math.floor((now - testStartedAt) / 1000));
  const currentRevision = adopted.at(-1)?.revision ?? standardRevision;

  function connectionFields(id: TeacherConnectionId, item: TeacherConnection, change: (item: TeacherConnection) => void) {
    const status = feedback[id];
    return <>
      <label className="field-label" htmlFor={`ai-${id}-provider`}>Fournisseur IA</label>
      <DesignSystemSelect id={`ai-${id}-provider`} disabled={connecting} value={item.provider} onChange={event => {
        const provider = event.target.value as TeacherProvider;
        change({ provider, address: defaultTeacherAddress[provider], token: '' });
      }}>
        <option value="ollama">Ollama</option>
        <option value="lmstudio">LM Studio</option>
        <option value="compatible">Serveur compatible</option>
      </DesignSystemSelect>
      <label className="field-label" htmlFor={id === 'primary' ? 'ai-endpoint' : `ai-${id}-endpoint`}>Adresse du serveur</label>
      <input id={id === 'primary' ? 'ai-endpoint' : `ai-${id}-endpoint`} type="url" disabled={connecting} value={item.address} onChange={event => change({ ...item, address: event.target.value })} />
      {item.provider !== 'ollama' && <details open={item.token ? true : undefined}>
        <summary>Authentification facultative</summary>
        <label className="field-label" htmlFor={`ai-${id}-token`}>Jeton d’accès</label>
        <input id={`ai-${id}-token`} type="password" disabled={connecting} autoComplete="off" value={item.token} onChange={event => change({ ...item, token: event.target.value })} />
      </details>}
      <div className="settings-actions">
        <button type="button" className="primary-button" disabled={connecting || !item.address.trim()} onClick={() => onTest(id, item)}>
          {status?.status === 'running' ? <>Connexion en cours… <span aria-hidden="true">· {testSeconds} s</span></> : 'Tester la connexion'}
        </button>
        {status?.status === 'running' && <button type="button" className="secondary-button" onClick={onCancel}>Arrêter</button>}
      </div>
      {status && <StatusNotice tone={status.status === 'error' ? 'error' : status.status === 'success' ? 'success' : 'info'}>{status.message}</StatusNotice>}
    </>;
  }

  function modelField(id: TeacherConnectionId, label: string, value: string, change: (model: string) => void, catalogueId: TeacherConnectionId) {
    const models = feedback[catalogueId]?.models?.filter(model => id === 'decision' ? model.decision !== false : model.decision !== true);
    return <>
      <label className="field-label" htmlFor={`ai-${id}-model`}>{label}</label>
      {models?.length ? <DesignSystemSelect id={`ai-${id}-model`} disabled={connecting} value={value} onChange={event => change(event.target.value)}>
        <option value="">Choisir un modèle</option>
        {value && !models.some(model => model.name === value) && <option value={value}>{value} · enregistré</option>}
        {models.map(model => <option key={model.name} value={model.name}>{model.label ?? model.name}</option>)}
      </DesignSystemSelect> : <input id={`ai-${id}-model`} disabled={connecting} value={value} onChange={event => change(event.target.value)} />}
    </>;
  }

  function specialistFields(id: 'diagram' | 'decision', title: string, model: TeacherModel | undefined) {
    const change = (next: TeacherModel | undefined) => onChange({ ...configuration, [id]: next });
    return <fieldset disabled={disabled} className="ai-config-section">
      <legend>{title}</legend>
      <label><input type="checkbox" disabled={connecting} checked={Boolean(model)} onChange={event => change(event.target.checked ? { model: '' } : undefined)} /> {id === 'diagram' ? 'Choisir un modèle pour les schémas scientifiques' : 'Configurer un modèle décisionnel'}</label>
      {model && <>
        <label><input type="checkbox" disabled={connecting} checked={Boolean(model.connection)} onChange={event => change({
          ...model, model: '', connection: event.target.checked ? { provider: primary.provider, address: primary.address, token: '' } : undefined,
        })} /> Utiliser une autre connexion</label>
        {model.connection && connectionFields(id, model.connection, connection => change({ ...model, connection, model: '' }))}
        {modelField(id, title, model.model, value => change({ ...model, model: value }), model.connection ? id : 'primary')}
      </>}
    </fieldset>;
  }

  return <div className="teacher-ai-settings ai-config ai-config-layout">
    <fieldset className="ai-config-section" disabled={disabled}>
      <legend>Connexion principale</legend>
      {connectionFields('primary', primary, connection => onChange({ ...configuration,
        primary: { ...connection, model: '' }, transcription: undefined }))}
      {modelField('primary', 'Modèle principal', primary.model, model => onChange({ ...configuration,
        primary: { ...primary, model }, transcription: undefined }), 'primary')}
    </fieldset>
    {specialistFields('diagram', 'Modèle pour les schémas', diagram)}
    {specialistFields('decision', 'Modèle décisionnel facultatif', decision)}
    {(onAdopt || adopted.length > 0) && <details className="ai-config-section">
      <summary>Profil de correction</summary>
      <fieldset disabled={disabled || connecting}>
      <p>Profil actif · {currentRevision === standardRevision ? 'Standard' : currentRevision}</p>
      {onAdopt && <form onSubmit={event => {
        event.preventDefault();
        const value = new FormData(event.currentTarget).get('revision');
        if (typeof value === 'string' && value.trim()) onAdopt(value.trim());
      }}>
        <label className="field-label" htmlFor="ai-profile-revision">Version publiée par le Laboratoire</label>
        <input id="ai-profile-revision" name="revision" required />
        <button type="submit" className="secondary-button">{adopting ? 'Vérification en cours…' : 'Adopter cette version'}</button>
      </form>}
      {adopted.length > 0 && <button type="button" className="secondary-button" onClick={onRollback}>Revenir au profil précédent</button>}
      </fieldset>
    </details>}
    {issue && <p role="status">{issue}</p>}
  </div>;
}
