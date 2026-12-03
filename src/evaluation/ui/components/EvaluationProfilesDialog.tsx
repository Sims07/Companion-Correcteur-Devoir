import { useRef, useState } from 'react';
import type { AiModelProfile } from '../../../shared/domain/aiModelProfiles.ts';
import { Button, DesignSystemSelect, Dialog, Switch } from '../../../shared/ui/design-system/index.ts';
import { configurationPromotion, configurationWorkloads, type ConfigurationWorkload } from '../../domain/configurationPromotion.ts';
import { promotionIssue } from '../../domain/radarPromotion.ts';
import type { RadarPromotions } from '../../ports/radarPromotions.ts';
import './EvaluationProfilesDialog.css';

interface EvaluationProfilesDialogProps {
  profiles: readonly AiModelProfile[];
  promotions?: RadarPromotions;
  activatePromotion?(revision: string): Promise<{ activated: boolean; issue?: string }>;
  selectedIds: readonly string[];
  busy: boolean;
  onChange: (ids: string[]) => void;
  onCreate: () => void;
  onEditCurrent: () => void;
  onEdit: (profile: AiModelProfile) => void;
  onManageDeletion: () => void;
  onClose: () => void;
}

const maxSelection = 3;

/** Model selection and editing are secondary tasks, not another permanent panel above tests. */
export function EvaluationProfilesDialog({
  profiles, promotions, activatePromotion, selectedIds, busy, onChange, onCreate, onEditCurrent, onEdit, onManageDeletion, onClose,
}: EvaluationProfilesDialogProps) {
  const [search, setSearch] = useState('');
  const [source, setSource] = useState<AiModelProfile>();
  const [category, setCategory] = useState<ConfigurationWorkload>('standard');
  const [activate, setActivate] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingLock = useRef(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const candidate = source && configurationPromotion(source, category);
  const issue = candidate && promotionIssue(candidate);

  async function publish() {
    if (!candidate || !promotions || issue || savingLock.current) return;
    savingLock.current = true;
    setSaving(true); setError('');
    try {
      const version = await promotions.promote(candidate);
      let result = 'Configuration promue vers Correction.';
      if (activate && activatePromotion) {
        try {
          const outcome = await activatePromotion(version.id);
          result = outcome.activated ? 'Configuration promue et activée dans Correction.'
            : ['Configuration promue, mais non activée.', outcome.issue, 'L’affectation précédente est conservée.'].filter(Boolean).join(' ');
        } catch {
          result = 'Configuration promue, mais activation non confirmée. Ouvrez les Réglages IA de Correction pour vérifier son affectation.';
        }
      }
      setMessage(result); setSource(undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'La publication a échoué. Réessayez.');
    } finally { savingLock.current = false; setSaving(false); }
  }
  const visibleProfiles = profiles.filter((profile) =>
    (profile.name + ' ' + profile.configuration.visionModel + ' ' + profile.configuration.analysisModel)
      .toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));

  function toggle(id: string, checked: boolean) {
    if (busy) return;
    const next = checked
      ? [...selectedIds.filter((value) => value !== id), id].slice(0, maxSelection)
      : selectedIds.filter((value) => value !== id);
    onChange(next);
  }

  if (candidate?.profile) {
    const p = candidate.profile;
    return <Dialog key="configuration-promotion" title="Promouvoir la configuration IA" subtitle={candidate.method}
      onClose={() => setSource(undefined)} dismissible={!saving}
      actions={<><Button variant="secondary" disabled={saving} onClick={() => setSource(undefined)}>Retour</Button>
        <Button type="button" disabled={saving || Boolean(issue)} onClick={() => void publish()}>
          {saving ? 'Publication en cours…' : 'Confirmer la promotion'}
        </Button></>}>
      <div className="evaluation-profiles-dialog">
        <p>La promotion crée une copie figée des réglages enregistrés pour la catégorie choisie. Modifier ou supprimer la configuration du Laboratoire ne modifiera pas la copie publiée.</p>
        <label className="evaluation-profiles-search">Catégorie de correction
          <DesignSystemSelect value={category} disabled={saving} onChange={(event) => {
            setCategory(event.target.value as ConfigurationWorkload); setError('');
          }}>
            {Object.entries(configurationWorkloads).map(([id,label]) => <option key={id} value={id}>{label}</option>)}
          </DesignSystemSelect>
        </label>
        <p><strong>{candidate.model || 'Modèle non renseigné'}</strong> · {p.validatedTransport}
          {' · '}{p.strategy === 'hybrid-choice' ? 'Hybride décisionnel' : p.strategy === 'hybrid-logprobs' ? 'Hybride LogProbs'
            : p.strategy === 'visual-decision' ? 'Décisionnelle sur image' : p.strategy === 'decision' ? 'Décisionnelle' : 'Générative'}</p>
        {category === 'standard' ? <p>Les options réservées aux schémas, comme le zoom et leur parallélisme, ne s’appliquent pas à la biologie.</p>
          : <p>Parallélisme {p.concurrency === 'auto' ? 'automatique' : '×' + p.concurrency} · {p.scheduling === 'continuous' ? 'Continu' : 'Vagues synchronisées'}
            {' · '}{p.granularity === 'auto' ? 'Granularité automatique' : p.granularity === 'criterion' ? 'Par critère' : 'Par sous-critère'}
            {' · Zoom '}{p.parameters?.smartZoom ? 'activé' : 'désactivé'}</p>}
        <details><summary>Voir les réglages copiés</summary>
          {p.roles.transcription && <p>Modèle de lecture · {p.roles.transcription.model}</p>}
          <p>Thinking · {p.parameters?.omitReasoningParameter ? 'Défaut du modèle' : p.parameters?.thinking ? p.parameters.reasoningEffort ?? 'Activé' : 'Désactivé'}</p>
          <p>Température · {p.parameters?.temperature ?? 'Défaut du modèle'} · Top-p · {p.parameters?.topP ?? 'Défaut du modèle'} · Top-k · {p.parameters?.topK ?? 'Défaut du modèle'}</p>
          <p>Contexte · {p.parameters?.contextLength ?? 'Défaut du modèle'} · Plafond de sortie · {p.parameters?.outputTokens ?? 'Automatique'}</p>
          {category === 'diagram' && <p>Contexte mère · {p.parameters?.sharedContext ? 'Activé' : 'Désactivé'} · Préfixe · {p.parameters?.prefixMode ?? 'Requêtes indépendantes'}</p>}
        </details>
        <p>Configuration directe, sans mesure Radar. L’adresse et le jeton du Laboratoire ne sont pas copiés.</p>
        {activatePromotion && <label><Switch checked={activate} disabled={saving || Boolean(issue)}
          onChange={event => setActivate(event.target.checked)} /> Activer dans Correction si le serveur est compatible</label>}
        {saving && <p role="status">Publication en cours…</p>}
        {(issue || error) && <p role="alert">{issue || error}</p>}
      </div>
    </Dialog>;
  }

  return <Dialog key="configuration-management" title="Gérer les configurations IA"  subtitle="Sélection, création et modification des modèles" size="wide"
    onClose={onClose} actions={<Button variant="primary" onClick={onClose}>Terminer</Button>}>
    <div className="evaluation-profiles-dialog">
      <p className="evaluation-profiles-dialog-intro">Sélectionnez jusqu’à trois configurations pour les batteries de tests.</p>
      <div className="evaluation-profiles-dialog-toolbar">
        <label className="evaluation-profiles-search">
          <span>Rechercher</span>
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
            placeholder="Nom ou modèle IA" aria-label="Rechercher une configuration" />
        </label>
        <Button variant="secondary" disabled={busy} onClick={onCreate}>+ Nouvelle configuration</Button>
        <Button variant="secondary" disabled={busy} onClick={onEditCurrent}>Modifier les réglages courants</Button>
        <Button variant="secondary" disabled={busy || profiles.length === 0} onClick={onManageDeletion}>Supprimer des configurations</Button>
      </div>
      {message && <p role="status">{message}</p>}
      <fieldset className="evaluation-profiles-dialog-list" aria-label="Configurations à exécuter">
        <legend>Modèles pour les tests <span aria-live="polite">{selectedIds.length} / {maxSelection}</span></legend>
        {visibleProfiles.map((profile) => {
          const checked = selectedIds.includes(profile.id);
          const disabled = busy || (!checked && selectedIds.length >= maxSelection);
          return <div key={profile.id} className={checked ? 'evaluation-profiles-dialog-item is-selected' : 'evaluation-profiles-dialog-item'}>
            <label className="evaluation-profiles-dialog-choice">
              <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => toggle(profile.id, event.target.checked)} />
              <span>
                <strong>{profile.name}</strong>
                <small>{profile.configuration.visionModel || 'Vision non définie'} · {profile.configuration.analysisModel || 'Analyse non définie'} · {profile.configuration.apiCompatible ? 'API compatible' : 'Ollama'}</small>
              </span>
            </label>
            <div className="evaluation-profiles-dialog-item-actions">
              <Button variant="secondary" disabled={busy} onClick={() => onEdit(profile)}>Modifier</Button>
              {promotions && <Button variant="secondary" disabled={busy} aria-label={'Promouvoir ' + profile.name} onClick={() => {
                setSource(structuredClone(profile));
                setCategory(!promotionIssue(configurationPromotion(profile, 'standard')) ? 'standard' : 'diagram');
                setActivate(false); setMessage(''); setError('');
              }}>Promouvoir</Button>}
            </div>
          </div>;
        })}
        {profiles.length === 0 && <p className="evaluation-profiles-dialog-empty">Aucune configuration enregistrée. Créez votre premier modèle pour commencer les tests.</p>}
        {profiles.length > 0 && visibleProfiles.length === 0 && <p className="evaluation-profiles-dialog-empty">Aucune configuration ne correspond à cette recherche.</p>}
      </fieldset>
      {selectedIds.length >= maxSelection && <p className="evaluation-profiles-dialog-limit">Trois modèles sélectionnés : décochez-en un pour en choisir un autre.</p>}
    </div>
  </Dialog>;
}
