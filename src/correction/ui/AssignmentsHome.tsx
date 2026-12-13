import { CopyActionIcon } from './components/CopyActionIcon.tsx';
import { notebookQuestions } from '../domain/notebookRoster.ts';
import './assignmentList.css';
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
  simpleRubric?: boolean;
};
type ArchivedCopy = { assignmentTitle?: string };
type Props = {
  advanced?: boolean;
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

export function AssignmentsHome({ advanced, voice, lastNotebookId, assignments, activeAssignmentId, archivedCorrections, backgroundJobs, currentCopy, onCreate, onDuplicate, onOpen, onOpenVoiceNotebook, onDelete, onReturn, disabled }: Props) {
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

  return <section className="assignments-home" data-assisted={!advanced} aria-labelledby="assignments-home-title">
    <div className="assignments-home-heading">
      <h2 id="assignments-home-title">Mes devoirs</h2>
    </div>
    {creating && <AssignmentCreationPanel onCreate={(details) => { onCreate(details); setCreating(false); }} onCancel={() => setCreating(false)} />}
    {(!creating || !advanced) && <>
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
      {!creating && <Button className="assignments-create-button" onClick={() => setCreating(true)} disabled={disabled}><CopyActionIcon name="add" /> Créer un devoir</Button>}
    </div>
    {filtered.length ? <div className="assignments-card-grid assignment-list" role="table" aria-label="Liste des devoirs">
      <div className="assignment-columns" role="row">
        {['Devoir', 'Classe', 'Progression', 'Moyenne', 'Actions'].map(label => <strong key={label} role="columnheader">{label}</strong>)}
      </div>
      {filtered.slice(start, start + pageSize).map(({ profile, archivedCount, maximumPoints, ready }) => {
      const book = summaries.get(profile.id);
      const active = profile.id === activeAssignmentId;
      const copyCounts = countAssignmentCopies(backgroundJobs, profile.id);
      const processingCount = copyCounts.processing + (currentCopy?.assignmentId === profile.id && currentCopy.status === 'processing' ? 1 : 0);
      const reviewCount = copyCounts.toReview + (currentCopy?.assignmentId === profile.id && currentCopy.status === 'to-review' ? 1 : 0);
      const retryCount = copyCounts.toRetry;
      const pendingCount = copyCounts.pending + (currentCopy?.assignmentId === profile.id && currentCopy.status === 'to-do' ? 1 : 0);
      const totalCopies = archivedCount + copyCounts.active + (currentCopy?.assignmentId === profile.id ? 1 : 0);
      const statusLabel = retryCount ? 'À reprendre' : processingCount ? 'Corrections en cours' : reviewCount ? 'À réviser' : pendingCount ? 'À corriger' : archivedCount ? 'Corrections terminées' : ready ? 'Prêt à corriger' : 'En préparation';
      const canEnter = onOpenVoiceNotebook && validNotebookQuestions(notebookQuestions(profile.rubric.criteria));
      const openLabel = active ? 'Reprendre le devoir' : ready ? 'Ouvrir le devoir' : 'Configurer le devoir';
      const date = profile.assessmentDate?.split('-').reverse().join('/');
      const management = <>
        <button type="button" className="secondary-button" onClick={() => onDuplicate(profile)} disabled={disabled} aria-label="Dupliquer sans les copies" title="Dupliquer sans les copies"><CopyActionIcon name="duplicate" /></button>
        <button type="button" className="secondary-button" onClick={() => onDelete(profile)} disabled={disabled || assignments.length <= 1} aria-label="Supprimer" title="Supprimer le devoir"><CopyActionIcon name="remove" /></button>
      </>;
      return <article role="row" className={active ? 'assignment-overview-card is-active' : 'assignment-overview-card'} key={profile.id}>
        <div role="rowheader" className="assignment-overview-title">
          <h3><button type="button" className="text-button" disabled={disabled} onClick={() => onOpen(profile)}
            aria-label={openLabel + ' · ' + profile.title}>{profile.title.trim() || 'Devoir sans titre'}</button></h3>
          <small>{[date, profile.kind === 'scientific-diagram' ? assignmentKindLabel(profile.kind) : '', `${book?.max ?? maximumPoints} points`].filter(Boolean).join(' · ')}</small>
          {profile.description && <small>{profile.description}</small>}
        </div>
        <span role="cell">{profile.classLabel || profile.educationLevel || '—'}</span>
        <div role="cell">
          <span className="assignment-status" data-complete={book?.finished}>
            {book?.count ? `${book.completed}/${book.count}` : totalCopies ? statusLabel : canEnter ? 'Prêt' : 'À préparer'}
          </span>
          {copyCounts.active > 0 && <small>{retryCount} à reprendre · {reviewCount} à réviser · {processingCount} en cours · {pendingCount} à corriger</small>}
        </div>
        <span role="cell">{book && book.average !== null ? `${format.format(book.average)}/${format.format(book.max)}` : '—'}</span>
        <div role="cell" className="assignment-row-actions">
          {canEnter && onOpenVoiceNotebook ? <Button variant="outline" onClick={() => onOpenVoiceNotebook(profile, book?.finished && !advanced)}
            disabled={disabled} aria-label={book?.finished && !advanced ? 'Résultats' : 'Saisir les notes'}>
            {book?.finished && !advanced ? 'Résultats' : book?.count ? 'Continuer' : 'Saisir les notes'} →
          </Button> : <Button variant="outline" onClick={() => onOpen(profile)} disabled={disabled}>Préparer le barème →</Button>}
          {advanced ? management : <details>
            <summary aria-label={'Autres actions pour ' + profile.title}>•••</summary>
            <div className="panel ds-action-group">
              <Button variant="quiet" disabled={disabled} onClick={() => onOpen(profile)}>{profile.simpleRubric ? 'Barème' : 'Ouvrir le devoir'}</Button>
              {management}
            </div>
          </details>}
        </div>
      </article>;
    })}</div> : <div className="assignments-empty"><span aria-hidden="true">⌕</span><h3>Aucun devoir trouvé</h3><p>Modifiez votre recherche ou créez un nouveau devoir.</p><button type="button" className="secondary-button" onClick={() => { setPage(0); setQuery(''); setFilter('all'); }}>Effacer les filtres</button></div>}
    {last > 0 && <nav className="ds-action-group" aria-label="Pages des devoirs">
      <Button variant="quiet" disabled={!start} onClick={() => setPage(start / pageSize - 1)}>Précédent</Button>
      <span role="status">{start + 1} à {Math.min(start + pageSize, filtered.length)} sur {filtered.length} devoirs</span>
      <Button variant="quiet" disabled={page >= last} onClick={() => setPage(page + 1)}>Suivant</Button>
    </nav>}
    {advanced && <div className="assignments-home-footer"><button type="button" className="text-button" onClick={onReturn} disabled={disabled}><CopyActionIcon name="back" />Retour au devoir actif</button></div>}
    </>}
  </section>;
}
