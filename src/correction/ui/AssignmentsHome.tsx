import { CopyActionIcon } from './components/CopyActionIcon.tsx';
import { notebookSummary } from '../domain/notebookSummary.ts';
import type { VoiceNotebookPort } from '../ports/voiceNotebook.ts';
import { Button } from '../../shared/ui/design-system/index.ts';
import { useMemo, useState } from 'react';
import { AssignmentCreationPanel, type NewAssignmentDetails } from './components/AssignmentCreationPanel.tsx';
import { validNotebookQuestions } from '../domain/voiceNotebook.ts';
import type { Rubric } from '../domain/rubric.ts';
import type { BackgroundJobSummary } from '../domain/backgroundCorrection.ts';
import { countAssignmentCopies } from '../domain/copyOverview.ts';
import { getAssignmentOverview } from '../domain/assignmentOverview.ts';
import { assignmentKindLabel, type AssignmentKind } from '../domain/assignmentKind.ts';

type AssignmentCardProfile = {
  id: string;
  title: string;
  description?: string;
  educationLevel?: string;
  classLabel?: string;
  assessmentDate?: string;
  rubric: Rubric;
  question: string;
  correctionMode: 'integrated' | 'separate';
  hasScientificDiagrams?: boolean;
  kind?: AssignmentKind;
};
type ArchivedCopy = { assignmentTitle?: string };
type Props = {
  voice?: VoiceNotebookPort;
  lastNotebookId?: string;
  currentCopy: { assignmentId: string; status: 'to-do' | 'processing' | 'to-review' } | null;
  assignments: AssignmentCardProfile[];
  activeAssignmentId: string;
  archivedCorrections: ArchivedCopy[];
  backgroundJobs: BackgroundJobSummary[];
  onCreate: (details: NewAssignmentDetails) => void;
  onDuplicate: (profile: AssignmentCardProfile) => void;
  onOpen: (profile: AssignmentCardProfile) => void;
  onOpenVoiceNotebook?: (profile: AssignmentCardProfile, results?: boolean) => void;
  onDelete: (profile: AssignmentCardProfile) => void;
  onReturn: () => void;
  disabled: boolean;
};
type Filter = 'all' | 'ongoing' | 'finished' | 'to-prepare';
const format = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
const pageSize = 5;

export function AssignmentsHome({ voice, lastNotebookId, assignments, activeAssignmentId, archivedCorrections, backgroundJobs, currentCopy, onCreate, onDuplicate, onOpen, onOpenVoiceNotebook, onDelete, onReturn, disabled }: Props) {
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [page, setPage] = useState(0);
  const summaries = useMemo(() => {
    const data = new Map<string, ReturnType<typeof notebookSummary>>();
    for (const { id } of assignments) {
      try {
        const book = voice?.load(id);
        if (book) data.set(id, notebookSummary(book));
      } catch { /* The notebook displays its own recovery message on opening. */ }
    }
    return data;
  }, [assignments, voice]);
  const recent = assignments.find(profile => profile.id === (lastNotebookId ?? activeAssignmentId));
  const summary = recent && summaries.get(recent.id);
  const { cards } = getAssignmentOverview(assignments, archivedCorrections, query);
  const filtered = cards.filter(({ profile, ready, archivedCount }) => {
    const book = summaries.get(profile.id);
    const pending = currentCopy?.assignmentId === profile.id || backgroundJobs.some(job => job.assignmentId === profile.id && job.status !== 'completed');
    const finished = !pending && (book?.count ? book.finished : archivedCount > 0);
    const preparing = !ready && !pending && !book?.count && !archivedCount;
    return filter === 'all' || filter === (finished ? 'finished' : preparing ? 'to-prepare' : 'ongoing');
  });
  const last = Math.max(0, Math.ceil(filtered.length / pageSize) - 1);
  const start = Math.min(page, last) * pageSize;

  return <section className="assignments-home" aria-labelledby="assignments-home-title">
    <div className="assignments-home-heading">
      <h2 id="assignments-home-title">Mes devoirs</h2>
      {!creating && <button type="button" className="primary-button assignments-create-button" onClick={() => setCreating(true)} disabled={disabled}><CopyActionIcon name="add" /> Créer un devoir</button>}
    </div>
    {creating ? <AssignmentCreationPanel onCreate={(details) => { onCreate(details); setCreating(false); }} onCancel={() => setCreating(false)} /> : <>
    {recent && summary && summary.count > 0 && onOpenVoiceNotebook && <section className="panel recent-notebook">
      <div><p className="eyebrow">Dernière session</p><h3>{recent.title}</h3>
        <span>{recent.classLabel && recent.classLabel + ' · '}{summary.completed}/{summary.count} copies terminées</span>
        <progress aria-label="Copies terminées" max={summary.count} value={summary.completed} />
        {summary.incomplete > 0 && <small>{summary.incomplete} à compléter</small>}
      </div>
      <div><Button disabled={disabled} onClick={() => onOpenVoiceNotebook(recent)}>Reprendre la dictée →</Button>
        {summary.active && <small>Dernière copie ouverte · {summary.active}</small>}</div>
    </section>}
    <div className="assignments-home-toolbar">
      <label className="assignments-search"><span aria-hidden="true">⌕</span><input type="search" aria-label="Rechercher un devoir" placeholder="Rechercher par nom, formation…" value={query} onChange={(event) => { setPage(0); setQuery(event.target.value); }} /></label>
      <div className="assignments-filters" role="group" aria-label="Filtrer les devoirs">
        {([['all', 'Tous'], ['to-prepare', 'À préparer'], ['ongoing', 'En cours'], ['finished', 'Terminés']] as const).map(([key, label]) =>
          <button type="button" key={key} className={filter === key ? 'active' : ''} aria-pressed={filter === key}
            onClick={() => { setPage(0); setFilter(key); }}>{label}</button>)}
      </div>
    </div>
    {filtered.length ? <div className="assignments-card-grid">{filtered.slice(start, start + pageSize).map(({ profile, archivedCount, maximumPoints, ready }) => {
      const book = summaries.get(profile.id);
      const active = profile.id === activeAssignmentId;
      const copyCounts = countAssignmentCopies(backgroundJobs, profile.id);
      const processingCount = copyCounts.processing + (currentCopy?.assignmentId === profile.id && currentCopy.status === 'processing' ? 1 : 0);
      const reviewCount = copyCounts.toReview + (currentCopy?.assignmentId === profile.id && currentCopy.status === 'to-review' ? 1 : 0);
      const retryCount = copyCounts.toRetry;
      const pendingCount = copyCounts.pending + (currentCopy?.assignmentId === profile.id && currentCopy.status === 'to-do' ? 1 : 0);
      const totalCopies = archivedCount + copyCounts.active + (currentCopy?.assignmentId === profile.id ? 1 : 0);
      const statusLabel = retryCount ? 'À reprendre' : processingCount ? 'Corrections en cours' : reviewCount ? 'À réviser' : pendingCount ? 'À corriger' : archivedCount ? 'Corrections terminées' : ready ? 'Prêt à corriger' : 'En préparation';
      return <article className={active ? 'assignment-overview-card is-active' : 'assignment-overview-card'} key={profile.id}>
        <div className="assignment-overview-top"><span className="assignment-overview-icon" aria-hidden="true">▤</span><span className={totalCopies ? 'assignment-status has-corrections' : ready ? 'assignment-status ready' : 'assignment-status preparing'}>{book?.count ? book.finished ? 'Terminé' : 'En cours' : statusLabel}</span></div>
        <div className="assignment-overview-title"><h3>{profile.title.trim() || 'Devoir sans titre'}</h3>{active && <span className="assignment-active-label">Actif</span>}</div>
        <p className="assignment-overview-meta">{[assignmentKindLabel(profile.kind), profile.classLabel || profile.educationLevel || 'Formation non renseignée',
          /^\d{4}-\d{2}-\d{2}$/.test(profile.assessmentDate ?? '') ? profile.assessmentDate?.split('-').reverse().join('/') : ''].filter(Boolean).join(' · ')}</p>
        {profile.description && <p className="assignment-overview-description">{profile.description}</p>}
        <div className="assignment-overview-stats"><strong>{book?.count ? `${book.completed}/${book.count}` : totalCopies}</strong><span>copie(s)</span><span className="assignment-stat-separator">·</span><span>{profile.rubric.criteria.length} critères</span><span className="assignment-stat-separator">·</span><span>{book?.max ?? maximumPoints} points</span>
          {book && book.average !== null && <strong>Moy. {format.format(book.average)}/{format.format(book.max)}</strong>}</div>
        {copyCounts.active > 0 && <p className="assignment-overview-activity">{retryCount} à reprendre · {reviewCount} à réviser · {processingCount} en cours · {pendingCount} à corriger</p>}
        <div className="assignment-overview-actions" role="group" aria-label={'Actions pour ' + profile.title}>
          <button type="button" className="assignment-open-button" onClick={() => onOpen(profile)} disabled={disabled}><CopyActionIcon name="open" />{active ? 'Reprendre le devoir' : ready ? 'Ouvrir le devoir' : 'Configurer le devoir'}</button>
          <button type="button" className="secondary-button" onClick={() => onDuplicate(profile)} disabled={disabled} aria-label="Dupliquer sans les copies" title="Dupliquer sans les copies"><CopyActionIcon name="duplicate" /></button>
          <button type="button" className="secondary-button" onClick={() => onDelete(profile)} disabled={disabled || assignments.length <= 1} aria-label="Supprimer" title="Supprimer le devoir"><CopyActionIcon name="remove" /></button>
        </div>
        {onOpenVoiceNotebook && <div className="ds-action-group">
          {book?.finished && <Button onClick={() => onOpenVoiceNotebook(profile, true)} disabled={disabled}>Résultats</Button>}
          <button type="button" className="secondary-button" onClick={() => onOpenVoiceNotebook(profile)}
            disabled={disabled || !validNotebookQuestions(profile.rubric.criteria.map(({ id, title, maxPoints }) => ({ id, label: title, maxPoints })))}>
            Saisir les notes
          </button>
        </div>}
      </article>;
    })}</div> : <div className="assignments-empty"><span aria-hidden="true">⌕</span><h3>Aucun devoir trouvé</h3><p>Modifiez votre recherche ou créez un nouveau devoir.</p><button type="button" className="secondary-button" onClick={() => { setPage(0); setQuery(''); setFilter('all'); }}>Effacer les filtres</button></div>}
    {last > 0 && <nav className="ds-action-group" aria-label="Pages des devoirs">
      <Button variant="quiet" disabled={!start} onClick={() => setPage(start / pageSize - 1)}>Précédent</Button>
      <span role="status">{start + 1} à {Math.min(start + pageSize, filtered.length)} sur {filtered.length} devoirs</span>
      <Button variant="quiet" disabled={page >= last} onClick={() => setPage(page + 1)}>Suivant</Button>
    </nav>}
    <div className="assignments-home-footer"><button type="button" className="text-button" onClick={onReturn} disabled={disabled}><CopyActionIcon name="back" />Retour au devoir actif</button></div>
    </>}
  </section>;
}
