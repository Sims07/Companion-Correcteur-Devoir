import { useEffect, useState } from 'react';
import { Button, DesignSystemSelect, Field, StatusNotice, Switch, TextInput } from '../../shared/ui/design-system/index.ts';
import { defaultTeacherAddress, standardRevision, type OperationalConfiguration, type TeacherConnection, type TeacherModel, type TeacherProvider } from '../../correction/domain/operationalConfiguration.ts';
import type { TeacherConnectionFeedback, TeacherConnectionId } from './useTeacherAiConfiguration.ts';
import './TeacherAiSettings.css';


interface Props {
  publications?: Pick<import('../../evaluation/ports/publishedExecutionProfiles.ts').PublishedExecutionProfiles, 'list' | 'subscribe'>;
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

export function TeacherAiSettings({ publications, configuration, feedback, onChange, onTest, onCancel, onAdopt, onRollback, issue, disabled, adopting }: Props) {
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

  const [choices,setChoices] = useState<Array<{id:string;label:string}>>([]);
  const [catalogueError,setCatalogueError] = useState(false);
  useEffect(() => {
    let active = true;
    const refresh = () => { void publications?.list?.().then(options => { if (active) { setChoices(options); setCatalogueError(false); } })
      .catch(() => { if (active) setCatalogueError(true); }); };
    const unsubscribe = publications?.subscribe?.(refresh);
    refresh();
    return () => { active = false; unsubscribe?.(); };
  },[publications]);

  function connectionFields(id: TeacherConnectionId, item: TeacherConnection, change: (item: TeacherConnection) => void) {
    const status = feedback[id];
    const endpointId = id === 'primary' ? 'ai-endpoint' : `ai-${id}-endpoint`;
    return <div className="ai-config-connection">
      <Field label="Fournisseur IA" htmlFor={`ai-${id}-provider`}>
        <DesignSystemSelect id={`ai-${id}-provider`} disabled={connecting} value={item.provider} onChange={event => {
          const provider = event.target.value as TeacherProvider;
          change({ provider, address: defaultTeacherAddress[provider], token: '' });
        }}>
          <option value="ollama">Ollama</option>
          <option value="lmstudio">LM Studio</option>
          <option value="compatible">Serveur compatible</option>
        </DesignSystemSelect>
      </Field>
      <Field label="Adresse du serveur" htmlFor={endpointId} required>
        <TextInput id={endpointId} type="url" disabled={connecting} value={item.address} onChange={event => change({ ...item, address: event.target.value })} />
      </Field>
      {item.provider !== 'ollama' && <details className="ai-config-experts">
        <summary>Authentification facultative</summary>
        <Field label="Jeton d’accès" htmlFor={`ai-${id}-token`}>
          <TextInput id={`ai-${id}-token`} type="password" disabled={connecting} autoComplete="off" value={item.token} onChange={event => change({ ...item, token: event.target.value })} />
        </Field>
      </details>}
      <div className="ai-config-connection-actions">
        <Button type="button" disabled={connecting || !item.address.trim()} onClick={() => onTest(id, item)}>
          {status?.status === 'running' ? <>Connexion en cours… <span aria-hidden="true">· {testSeconds} s</span></> : 'Tester la connexion'}
        </Button>
        {status?.status === 'running' && <Button type="button" variant="secondary" onClick={onCancel}>Arrêter</Button>}
      </div>
      {status && <div className="teacher-ai-connection-status">
        <StatusNotice tone={status.status === 'error' ? 'error' : status.status === 'success' ? 'success' : 'info'}>
          {status.status === 'error' ? 'Impossible de joindre le serveur IA. Vérifiez que le serveur fonctionne et que son adresse est correcte.' : status.message}
        </StatusNotice>
        {status.status === 'error' && <details><summary>Détails techniques</summary><p>{status.message}</p></details>}
      </div>}
    </div>;
  }

  function modelField(id: TeacherConnectionId, label: string, value: string, change: (model: string) => void, catalogueId: TeacherConnectionId) {
    const models = feedback[catalogueId]?.models?.filter(model => id === 'decision' ? model.decision !== false : model.decision !== true);
    const fieldId = `ai-${id}-model`;
    return <Field label={label} htmlFor={fieldId} required={id === 'primary'}>
      {models?.length ? <DesignSystemSelect id={fieldId} disabled={connecting} value={value} onChange={event => change(event.target.value)}>
        <option value="">Choisir un modèle</option>
        {value && !models.some(model => model.name === value) && <option value={value}>{value} · enregistré</option>}
        {models.map(model => <option key={model.name} value={model.name}>{model.label ?? model.name}</option>)}
      </DesignSystemSelect> : <TextInput id={fieldId} disabled={connecting} value={value} onChange={event => change(event.target.value)} />}
    </Field>;
  }

  function specialistFields(id: 'diagram' | 'decision', title: string, description: string, model: TeacherModel = { model: '', enabled: false }) {
    const change = (next: TeacherModel) => onChange({ ...configuration, [id]: next });
    const enabled = model.enabled !== false;
    const connection = model.useSeparateConnection !== false ? model.connection : undefined;
    return <fieldset disabled={disabled} className="ai-config-section" aria-labelledby={`ai-${id}-title`}>
      <h3><label className="teacher-ai-section-heading">
        <span id={`ai-${id}-title`}>{title}</span>
        <Switch disabled={connecting} checked={enabled} aria-labelledby={`ai-${id}-title`}
          aria-describedby={`ai-${id}-description`} onChange={event => change({ ...model, enabled: event.target.checked })} />
      </label></h3>
      <p className="teacher-ai-description" id={`ai-${id}-description`}>{description}</p>
      {enabled && <>
        <label className="teacher-ai-connection-toggle">
          <span>Utiliser une autre connexion</span>
          <Switch disabled={connecting} checked={Boolean(connection)} onChange={event => change({
            ...model, useSeparateConnection: event.target.checked,
            connection: model.connection ?? (event.target.checked ? { provider: primary.provider, address: primary.address, token: '' } : undefined),
          })} />
        </label>
        {connection && connectionFields(id, connection, next => change({ ...model, connection: next }))}
        {modelField(id, id === 'diagram' ? 'Modèle spécialisé' : 'Modèle décisionnel', model.model,
          value => change({ ...model, model: value }), connection ? id : 'primary')}
      </>}
    </fieldset>;
  }

  return <div className="teacher-ai-settings ai-config">
    <fieldset className="ai-config-section" disabled={disabled} aria-label="Connexion IA">
      <h3>Connexion IA et modèle principal</h3>
      {connectionFields('primary', primary, connection => onChange({ ...configuration,
        primary: { ...connection, model: '' }, transcription: undefined }))}
      {modelField('primary', 'Modèle principal', primary.model, model => onChange({ ...configuration,
        primary: { ...primary, model }, transcription: undefined }), 'primary')}
    </fieldset>
    {specialistFields('diagram', 'Modèle pour les schémas scientifiques', 'Utilisez un modèle spécialisé pour analyser les dessins et schémas scientifiques.', diagram)}
    {specialistFields('decision', 'Modèle décisionnel facultatif', 'Utilisez un modèle complémentaire pour accélérer certaines étapes de la correction.', decision)}
    {(onAdopt || adopted.length > 0) && <details className="ai-config-section ai-config-experts">
      <summary>Profil de correction</summary>
      <fieldset disabled={disabled || connecting}>
        <p>Profil actif · {currentRevision === standardRevision ? 'Standard' : currentRevision}</p>
        {onAdopt && <form onSubmit={event => {
          event.preventDefault();
          const value = new FormData(event.currentTarget).get('revision');
          if (typeof value === 'string' && value.trim()) onAdopt(value.trim());
        }}>
          <Field label="Version publiée par le Laboratoire" htmlFor="ai-profile-revision" required>
            <DesignSystemSelect id="ai-profile-revision" name="revision" required defaultValue="">
              <option value="">{choices.length ? 'Choisir une méthode' : 'Aucune méthode promue'}</option>
              {choices.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
            </DesignSystemSelect>
          </Field>
          {catalogueError && <p role="alert">Lecture des méthodes publiées impossible.</p>}
          <Button type="submit" disabled={!choices.length || adopting} variant="secondary">{adopting ? 'Vérification en cours…' : 'Adopter cette version'}</Button>
        </form>}
        {adopted.length > 0 && <Button type="button" variant="secondary" onClick={onRollback}>Revenir au profil précédent</Button>}
      </fieldset>
    </details>}
    {issue && <StatusNotice tone="info">{issue}</StatusNotice>}
  </div>;
}
