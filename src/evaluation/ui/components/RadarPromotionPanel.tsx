import { useEffect, useRef, useState } from 'react';
import { Button, Dialog, DesignSystemSelect, Switch } from '../../../shared/ui/design-system/index.ts';
import { experimentalPromotion, family, fingerprint, promotionIssue, type Candidate, type Promotion } from '../../domain/radarPromotion.ts';
import type { RadarPromotions } from '../../ports/radarPromotions.ts';
import type { ExperimentalLabRepository } from '../../ports/experimentalLabRepository.ts';

const categories = { standard: 'Biologie classique', diagram: 'Schémas scientifiques', mixed: 'Devoir mixte' };
const date = (d: string) => new Date(d).toLocaleString('fr-FR');

function CampaignAction({ candidates, versions, choose, disabled }: { candidates: Candidate[]; versions: Promotion[];
  choose: (candidate: Candidate) => void; disabled: boolean }) {
  const [selected,setSelected] = useState('');
  const c = candidates.find(row => row.campaign === selected) ?? candidates.find(row => !promotionIssue(row)) ?? candidates[0]!;
  const active = versions.find(v => v.active && family(v) === family(c));
  const identical = active && fingerprint(active.profile) === fingerprint(c.profile);
  const issue = promotionIssue(c);
  const state = issue ?? (identical ? 'Promue' : active ? 'Nouvelle configuration disponible' : 'Non promue');
  return <article><h4>{c.method} · {c.model}</h4>
    <p>{categories[c.category]} · {state}</p>
    {issue && c.runs > c.errors && <p>{c.runs - c.errors} passage(s) réussi(s) conservé(s). Aucun réglage actuel ne sera substitué à celui de la campagne.</p>}
    {candidates.length > 1 ? <label>Campagne de référence<DesignSystemSelect value={c.campaign} onChange={event => setSelected(event.target.value)}>
      {candidates.map((row,i) => <option key={row.campaign} value={row.campaign}>
        {date(row.date)} · Essai {candidates.length-i} · {row.score?.toFixed(1) ?? '—'}/100</option>)}</DesignSystemSelect></label> : <p>{date(c.date)}</p>}
    <Button disabled={disabled || Boolean(issue) || identical} onClick={() => choose(c)}>Promouvoir vers Correction</Button>
  </article>;
}
export function RadarPromotionPanel({ store, candidates, lab, showHistory = false, activatePromotion }: {
  activatePromotion?(revision: string): Promise<{ activated: boolean; issue?: string }>;
  store: RadarPromotions; candidates: Candidate[]; lab?: ExperimentalLabRepository; showHistory?: boolean;
}) {
  const [versions,setVersions] = useState<Promotion[]>([]);
  const [experiments,setExperiments] = useState<Candidate[]>([]);
  const [selected,setSelected] = useState<Candidate>();
  const [activate,setActivate] = useState(false);
  const choose = (candidate?: Candidate) => { setActivate(false); setSelected(candidate); };
  const [busy,setBusy] = useState(false);
  const lock = useRef(false);
  const [message,setMessage] = useState('');
  const [error,setError] = useState('');
  useEffect(() => {
    let active = true;
    const refresh = () => { void store.history().then(rows => { if (active) setVersions(rows); })
      .catch(() => { if (active) setError('Lecture des promotions impossible.'); }); };
    const unsub = store.subscribe(refresh);
    refresh();
    void lab?.campaigns().then(rows => { if (active) setExperiments(rows.map(experimentalPromotion)); })
      .catch(() => { if (active) setError('Lecture des campagnes expérimentales impossible.'); });
    return () => { active = false; unsub(); };
  },[store,lab]);
  async function save(work: () => Promise<unknown>, success: string) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true); setError(''); setMessage('Enregistrement en cours…');
    try { const result = await work(); choose(undefined); setMessage(typeof result === 'string' ? result : success); }
    catch (e) { setError(e instanceof Error ? e.message : 'Enregistrement impossible. Réessayez.'); setMessage(''); }
    finally { lock.current = false; setBusy(false); }
  }
  const groups = new Map<string,Candidate[]>();
  for (const c of [...candidates,...experiments].sort((a,b) => b.date.localeCompare(a.date))) {
    const key = family(c);
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key)!.push(c);
  }
  const p = selected?.profile;
  return <section aria-label="Promotion vers Correction"><h3>Méthodes pour Correction</h3>
    {[...groups].map(([key,rows]) => <CampaignAction key={key} candidates={rows} versions={versions} choose={choose} disabled={busy}/>)}
    {message && <p role="status">{message}</p>}{error && !selected && <p role="alert">{error}</p>}
    {selected && p && <Dialog title="Confirmer la promotion" onClose={() => choose(undefined)} dismissible={!busy}
      actions={<Button disabled={busy} onClick={() => void save(async () => {
        const version = await store.promote(selected);
        if (!activate || !activatePromotion) return;
        const activation = await activatePromotion(version.id);
        return activation.activated ? 'Méthode promue et activée dans Correction.'
          : ['Méthode promue, mais non activée.', activation.issue, 'Votre affectation précédente est conservée.'].filter(Boolean).join(' ');
      },'Méthode promue vers Correction.')}>
        {busy ? 'Enregistrement…' : 'Confirmer la promotion'}</Button>}>
      <strong>{selected.method} · {selected.model}</strong><p>{categories[selected.category]} · {date(selected.date)}</p>
      {p.roles.decision && <p>Modèle décisionnel · {p.roles.decision.model}</p>}
      <p>{p.validatedTransport} · Parallélisme ×{p.concurrency} · {p.scheduling === 'continuous' ? 'Continu' : 'Vagues synchronisées'}
        {' · '}{p.granularity === 'subcriterion' ? 'Par sous-critère' : p.granularity === 'criterion' ? 'Par critère' : 'Granularité automatique'}</p>
      {p.roles.generation && p.roles.generation.model !== selected.model && <p>Modèle génératif · {p.roles.generation.model}</p>}
      <p>Raisonnement {p.parameters?.thinking ? p.parameters.reasoningEffort ?? 'activé' : 'désactivé'} · Zoom {p.parameters?.smartZoom ? 'activé' : 'désactivé'}</p>
      <p>{selected.score?.toFixed(1)} / 100 · {selected.runs} passages · {selected.errors} en erreur{selected.meanMs !== undefined && ' · '+(selected.meanMs/1000).toFixed(1)+' s en moyenne'}</p>
      {selected.warnings.map(w => <p key={w}>{w}</p>)}
      {selected.repeatSpread !== undefined && <p>Écart maximal sur une même copie · {selected.repeatSpread.toFixed(2)} point(s)</p>}
      {selected.instability !== undefined && <p>Variation entre répétitions · {(100*selected.instability).toFixed(1)} %</p>}
      <details><summary>Paramètres d’exécution enregistrés</summary>
        <p>Contexte · {p.parameters?.contextLength ?? 'Défaut du serveur'} · Sortie · {p.parameters?.outputTokens ?? 'Défaut du serveur'}</p>
        <p>Température · {p.parameters?.temperature ?? 'Défaut du serveur'} · Top-p · {p.parameters?.topP ?? 'Défaut du serveur'} · Top-k · {p.parameters?.topK ?? 'Défaut du serveur'}</p>
        <p>Contexte multimodal partagé · {p.parameters?.sharedContext ? 'Activé' : 'Désactivé'} · Repli génératif · {p.fallback === 'generate-on-abstention' ? 'Sur abstention' : 'Désactivé'}</p>
      </details>
      <p>Ces résultats concernent le corpus de la campagne sélectionnée.</p>
      {activatePromotion && <label>
        <Switch checked={activate} disabled={busy} onChange={event => setActivate(event.target.checked)} />
        Activer pour cette catégorie dans Correction si le serveur est compatible
      </label>}
      {error && <p role="alert">{error}</p>}
    </Dialog>}
    {showHistory && <details><summary>Historique des promotions</summary>{versions.length === 0 && <p>Aucune méthode promue.</p>}
      {[...versions].reverse().map(v => <article key={v.id}><strong>{v.model} · {v.method} · v{v.version}</strong>
        <p>{categories[v.category]} · {v.configurationId ? 'Configuration directe, sans mesure Radar' : 'Campagne du ' + date(v.date)} · {v.active ? 'Disponible dans Correction' : v.withdrawn === false ? v.configurationId ? 'Remplacée · reste utilisable dans Correction' : 'Remplacée dans le Radar · reste utilisable dans Correction' : 'Retirée'}</p>
        <Button variant="secondary" disabled={busy} onClick={() => void save(() => store.activate(v.id,!v.active),
          v.active ? 'Promotion retirée.' : 'Version restaurée.')}>{v.active ? 'Retirer la promotion' : 'Restaurer cette version'}</Button>
        {!v.active && v.withdrawn === false && <Button variant="secondary" disabled={busy}
          onClick={() => void save(() => store.activate(v.id,false),'Promotion retirée.')}>Retirer aussi de Correction</Button>}
      </article>)}</details>}
  </section>;
}
