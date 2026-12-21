import { useEffect, useState } from 'react';
import { Button, DesignSystemSelect, Field, StatusNotice, Switch, TextInput } from '../../shared/ui/design-system/index.ts';
import { defaultTeacherAddress, operationalTransport, standardRevision, type CorrectionWorkload, type OperationalConfiguration, type TeacherConnection, type TeacherModel, type TeacherProvider } from '../../correction/domain/operationalConfiguration.ts';
import type { CorrectionMethodCard } from '../../correction/application/correctionMethodSettings.ts';
import type { TeacherConnectionFeedback, TeacherConnectionId } from './useTeacherAiConfiguration.ts';
import { supportsSharedResponsesContext } from '../../shared/domain/sharedResponsesContext.ts';
import { personalMethodDefaults, personalWorkloads } from '../../correction/domain/personalCorrectionMethod.ts';
import { methodNames, TeacherPersonalMethodFields } from './TeacherPersonalMethodFields.tsx';
import './TeacherAiSettings.css';


interface Props {
  methods: CorrectionMethodCard[];
  catalogueIssue?: string;
  configuration: OperationalConfiguration;
  feedback: Partial<Record<TeacherConnectionId, TeacherConnectionFeedback>>;
  onChange(next: OperationalConfiguration): void;
  onTest(id: TeacherConnectionId, connection: TeacherConnection): void;
  onCancel(): void;
  onAdopt?(revision: string, category: CorrectionWorkload): void;
  onStandard(category: CorrectionWorkload): void;
  onRollback(category: CorrectionWorkload): void;
  issue?: string;
  adopting: boolean;
  disabled: boolean;
}

export function TeacherAiSettings({ methods, catalogueIssue, configuration, feedback, onChange, onTest, onCancel, onAdopt, onRollback, onStandard, issue, disabled, adopting }: Props) {
  const { primary, diagram, decision } = configuration;
  const [expert, setExpert] = useState(() => {
    try { return localStorage.getItem('companion:ai-settings:expert') === 'true'; }
    catch { return false; }
  });
  function showExpert(show: boolean) {
    setExpert(show);
    try { localStorage.setItem('companion:ai-settings:expert', String(show)); } catch { /* Display preference only. */ }
  }

  const testStartedAt = Object.values(feedback).find(result => result?.status === 'running')?.startedAt;
  const connecting = testStartedAt !== undefined;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!connecting) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [connecting]);
  const testSeconds = testStartedAt === undefined ? 0 : Math.max(0, Math.floor((now - testStartedAt) / 1000));
  function connectionFields(id: TeacherConnectionId, item: TeacherConnection, change: (item: TeacherConnection) => void) {
    const status = feedback[id];
    const endpointId = id === 'primary' ? 'ai-endpoint' : `ai-${id}-endpoint`;
    return <div className="ai-config-connection">
      <Field label="Fournisseur IA" htmlFor={`ai-${id}-provider`}>
        <DesignSystemSelect id={`ai-${id}-provider`} disabled={connecting} value={item.provider} onChange={event => {
          const provider = event.target.value as TeacherProvider;
          change({ provider, address: defaultTeacherAddress[provider], token: '' });
        }}>
          {item.provider === 'ollama' && <option disabled value="ollama">Ancienne connexion Ollama</option>}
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

  function modelField(id: TeacherConnectionId | 'transcription', label: string, value: string, change: (model: string) => void, catalogueId: TeacherConnectionId) {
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
    <section className="ai-config-section">
      <label className="teacher-ai-section-heading">
        <strong>Mode expert</strong>
        <Switch checked={expert} onChange={event => showExpert(event.target.checked)} aria-describedby="teacher-expert-description" />
      </label>
      <p className="teacher-ai-description" id="teacher-expert-description">Affiche les réglages avancés. Les masquer ne change ni les modèles ni la méthode utilisée.</p>
    </section>
    <section className="ai-config-section" aria-label="Méthodes utilisées">
      <h3>Méthodes utilisées pour les prochaines corrections</h3>
      <dl className="teacher-method-summary">
        {methods.map(card => <div key={card.category}>
          <dt>{categoryNames[card.category]}</dt>
          <dd>{!primary.model.trim() && !card.method
              ? feedback.primary?.status === 'success' && feedback.primary.models?.some(model => model.decision !== true)
                ? 'Choisissez un modèle principal détecté'
                : 'Configurez la connexion et choisissez un modèle principal'
              : card.category === 'mixed' && (!card.method || card.method.fallback) ? 'Routage par contenu' : methodOrigin(card)}
            {card.method && !(card.category === 'mixed' && card.method.fallback) && <> · {methodNames[card.method.profile.strategy]}</>}
            {card.models.length > 0 && <> · {card.models.join(' · ')}</>}
            {card.method?.label && card.method.source !== 'personal' && <> · {card.method.label}</>}
            {card.compatibility && <p>{card.compatibility}</p>}
          </dd>
        </div>)}
      </dl>
    </section>
    <fieldset className="ai-config-section" disabled={disabled} aria-label="Connexion IA">
      <h3>Connexion IA et modèle principal</h3>
      {connectionFields('primary', primary, connection => onChange({ ...configuration,
        primary: { ...connection, model: '' }, transcription: undefined }))}
      {modelField('primary', 'Modèle principal', primary.model, model => onChange({ ...configuration,
        primary: { ...primary, model }, transcription: undefined }), 'primary')}
    </fieldset>
    {expert && <>
    {specialistFields('diagram', 'Modèle pour les schémas scientifiques', 'Utilisez un modèle spécialisé pour analyser les dessins et schémas scientifiques.', diagram)}
    {specialistFields('decision', 'Modèle décisionnel facultatif', 'Utilisez un modèle complémentaire pour accélérer certaines étapes de la correction.', decision)}
    <fieldset className="ai-config-section" disabled={disabled} aria-labelledby="teacher-transcription-title">
      <h3 id="teacher-transcription-title">Modèle de lecture des copies</h3>
      <p className="teacher-ai-description">Laissez vide pour utiliser le modèle principal.</p>
      {modelField('transcription', 'Modèle de lecture', configuration.transcription ?? '',
        value => onChange({ ...configuration, transcription: value || undefined }), 'primary')}
    </fieldset>
    {personalWorkloads.map(category => <TeacherPersonalMethodFields key={category} category={category}
      title={'Réglages personnels · ' + categoryNames[category]} canShareTextContext={supportsSharedResponsesContext(operationalTransport(primary))}
      value={configuration.personalMethods?.[category] ?? personalMethodDefaults} disabled={disabled || connecting}
      onChange={value => onChange({ ...configuration, personalMethods: { ...configuration.personalMethods, [category]: value } })} />)}
    <details className="ai-config-section ai-config-experts">
      <summary>Profil de correction</summary>
      {catalogueIssue && <StatusNotice tone="info">{catalogueIssue}</StatusNotice>}
      {configuration.adopted.at(-1)?.profile.validatedWorkload === undefined && configuration.adopted.length > 0 &&
        <p>Un ancien profil sans catégorie est conservé. Choisissez une méthode pour chaque catégorie à remplacer.</p>}
      <div className="teacher-method-grid">
        {methods.map(card => <MethodCard key={card.category} card={card} disabled={disabled || connecting}
          adopting={adopting} onAdopt={onAdopt} onStandard={onStandard} onRollback={onRollback} />)}
      </div>
    </details>
    </>}
    {issue && <StatusNotice tone="info">{issue}</StatusNotice>}
  </div>;
}


const categoryNames = { standard: 'Biologie classique', diagram: 'Schémas scientifiques', mixed: 'Devoirs mixtes' };
function methodOrigin({ method }: CorrectionMethodCard) {
  if (method?.source === 'personal') return 'Réglages personnels';
  if (!method) return 'Méthode non disponible';
  return method.revision === standardRevision ? 'Standard' : 'Laboratoire';
}

function MethodCard({ card, disabled, adopting, onAdopt, onStandard, onRollback }: {
  card: CorrectionMethodCard;
  disabled: boolean; adopting: boolean;
  onAdopt?(revision: string, category: CorrectionWorkload): void;
  onStandard(category: CorrectionWorkload): void;
  onRollback(category: CorrectionWorkload): void;
}) {
  const { category, assigned, method, choices, compatibility, models, hasPrevious } = card;
  const [selected, setSelected] = useState('');
  const availableChoice = choices.find(item => item.method.revision === selected);
  const promoted = Boolean(method && method.revision !== standardRevision && method.source !== 'personal');
  const title = categoryNames[category];
  const id = 'teacher-method-' + category;
  return <section className="teacher-method-card" aria-label={title}>
    <h3>{title}</h3>
    <p>{category === 'mixed' && (!method || method.fallback) ? 'Routage automatique par contenu'
      : 'Profil actif · ' + methodOrigin(card)}</p>
    <p>{models.join(' · ') || 'Aucun modèle opérationnel sélectionné'}
      {method && <> · {methodNames[method.profile.strategy]}</>}</p>
    {method?.label && <p>{method.label}</p>}
    {method?.promotedAt && <p>Promotion du {new Date(method.promotedAt).toLocaleDateString('fr-FR')}</p>}
    {compatibility && <StatusNotice tone="info">{compatibility}{method?.fallback ? (
      category === 'mixed' ? ' Routage par contenu utilisé.' : ' Profil Standard utilisé.'
    ) : ''}</StatusNotice>}
    {promoted && !compatibility && <p>Compatible avec les réglages actuels.</p>}
    {onAdopt && choices.length > 0 && <form onSubmit={event => {
      event.preventDefault();
      if (availableChoice && !availableChoice.issue) onAdopt(availableChoice.method.revision, category);
    }}>
      <Field label="Version publiée par le Laboratoire" htmlFor={id} required>
        <DesignSystemSelect id={id} required disabled={disabled} value={selected} onChange={event => setSelected(event.target.value)}>
          <option value="">Choisir une méthode</option>
          {choices.map(({ method: choice, issue }) => <option key={choice.revision} value={choice.revision}
            disabled={Boolean(issue && choices.length > 1)}>{choice.label || methodNames[choice.profile.strategy]}{issue ? ' · incompatible' : ''}</option>)}
        </DesignSystemSelect>
      </Field>
      {availableChoice?.issue && <StatusNotice tone="info">{availableChoice.issue}</StatusNotice>}
      <Button type="submit" disabled={disabled || !availableChoice || !!availableChoice.issue} variant="secondary">
        {adopting ? 'Vérification en cours…' : 'Activer cette méthode'}
      </Button>
    </form>}
    <div className="teacher-ai-connection-actions">
      {assigned && <Button type="button" disabled={disabled} variant="secondary" onClick={() => onStandard(category)}>
        {category === 'mixed' ? 'Revenir au routage automatique' : 'Revenir au Standard'}
      </Button>}
      {(hasPrevious || (assigned && !assigned.profile.validatedWorkload)) &&
        <Button type="button" disabled={disabled} variant="secondary" onClick={() => onRollback(category)}>Revenir au profil précédent</Button>}
    </div>
    {promoted && method && <details>
      <summary>Détails de la méthode</summary>
      <p>{method.profile.validatedTransport || 'Transport de la connexion'} · Parallélisme {method.profile.concurrency === 'auto' ? 'automatique' : '×' + method.profile.concurrency} · {method.profile.granularity}</p>
    </details>}
  </section>;
}
