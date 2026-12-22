import { CopyActionIcon } from './components/CopyActionIcon.tsx';
import { notebookQuestions } from '../domain/notebookRoster.ts';
import './assignmentList.css';
import { gradingProgress, notebookSummary } from '../domain/notebookSummary.ts';
import type { VoiceNotebookPort } from '../ports/voiceNotebook.ts';
import { Button } from '../../shared/ui/design-system/index.ts';
import { useMemo, useState } from 'react';
import { AssignmentCreationPanel, type NewAssignmentDetails } from './components/AssignmentCreationPanel.tsx';
import { validNotebookQuestions, type Notebook } from '../domain/voiceNotebook.ts';
import type { Rubric } from '../domain/rubric.ts';
import type { BackgroundJobSummary } from '../domain/backgroundCorrection.ts';
import { countAssignmentCopies } from '../domain/copyOverview.ts';
import { getAssignmentOverview } from '../domain/assignmentOverview.ts';
import { assignmentKindLabel, type AssignmentKind } from '../domain/assignmentKind.ts';

export type AssignmentCardProfile = {
  assessmentType?: import("../domain/gradebook.ts").AssessmentType;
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
export type AssignmentHomeProps = {
  advanced?: boolean;
  onToggleGradebook?: () => void;
  voice?: VoiceNotebookPort;
  readNotebook?: (profile: AssignmentCardProfile) => Notebook | null;
  lastNotebookId?: string;
  currentCopy: { assignmentId: string; status: 'to-do' | 'processing' | 'to-review' } | null;
  assignments: AssignmentCardProfile[];
  activeAssignmentId: string;
  archivedCorrections: ArchivedCopy[];
  backgroundJobs: BackgroundJobSummary[];
  onCreate: (details: NewAssignmentDetails) => void;
  onDuplicate: (profile: AssignmentCardProfile) => void;
  onOpen: (profile: AssignmentCardProfile, destination?: 'rubric' | 'copies') => void;
  onOpenVoiceNotebook?: (profile: AssignmentCardProfile, results?: boolean) => void;
  onDelete: (profile: AssignmentCardProfile) => void;
  onReturn: () => void;
  disabled: boolean;
};
const progressLabels = {
  rubric: 'Barème à préparer',
  empty: 'Notes à saisir',
  entering: 'Saisie en cours',
  complete: 'Notes complètes',
} satisfies Record<ReturnType<typeof gradingProgress>, string>;
const notebookFilters = ['all', 'rubric', 'empty', 'entering', 'complete'] as const;
const correctionFilters = ['all', 'to-prepare', 'ongoing', 'finished'] as const;
const filterLabels = { all: 'Tous', 'to-prepare': 'À préparer', ongoing: 'En cours', finished: 'Terminés', ...progressLabels };
type Filter = keyof typeof filterLabels;
function assessmentDate(date?: string) {
  return date ? <time dateTime={date}>{date.split('-').reverse().join('/')}</time> : null;
}
function copyProgress({ completed, count }: ReturnType<typeof notebookSummary>) {
  return `${completed}/${count} ${count === 1 ? 'copie notée' : 'copies notées'}`;
}
const format = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
const pageSize = 5;

export function AssignmentsHome({ onToggleGradebook, advanced, voice, readNotebook, lastNotebookId, assignments, activeAssignmentId, archivedCorrections, backgroundJobs, currentCopy, onCreate, onDuplicate, onOpen, onOpenVoiceNotebook, onDelete, onReturn, disabled }: AssignmentHomeProps) {
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [page, setPage] = useState(0);
  const summaries = useMemo(() => {
    const data = new Map<string, ReturnType<typeof notebookSummary> & { rubricReady: boolean }>();
    for (const profile of assignments) {
      try {
        const book = readNotebook ? readNotebook(profile) : voice?.load(profile.id);
        if (book) data.set(profile.id, { ...notebookSummary(book, undefined, backgroundJobs),
          rubricReady: validNotebookQuestions(notebookQuestions(profile.rubric.criteria, book)) });
      } catch { /* The notebook displays its own recovery message on opening. */ }
    }
    return data;
  }, [assignments, voice, readNotebook, backgroundJobs]);
  const recent = assignments.find(profile => profile.id === (lastNotebookId ?? activeAssignmentId));
  const summary = recent && summaries.get(recent.id);
  const { cards } = getAssignmentOverview(assignments, archivedCorrections, query);
  const filters = advanced ? correctionFilters : notebookFilters;
  const filtered = cards.map(card => {
    const book = summaries.get(card.profile.id);
    const canEnter = !!onOpenVoiceNotebook && (book?.rubricReady ?? validNotebookQuestions(notebookQuestions(card.profile.rubric.criteria)));
    return { ...card, canEnter, progress: gradingProgress(canEnter, book) };
  }).filter(({ profile, ready, archivedCount, progress }) => {
    if (filter === 'all') return true;
    if (!advanced) return filter === progress;
    const book = summaries.get(profile.id);
    const pending = currentCopy?.assignmentId === profile.id || backgroundJobs.some(job => job.assignmentId === profile.id && job.status !== 'completed');
    const finished = !pending && (book?.count ? book.finished : archivedCount > 0);
    const preparing = !ready && !pending && !book?.count && !archivedCount;
    return filter === (finished ? 'finished' : preparing ? 'to-prepare' : 'ongoing');
  });
  const last = Math.max(0, Math.ceil(filtered.length / pageSize) - 1);
  const start = Math.min(page, last) * pageSize;

  return <section className="assignments-home" data-assisted={!advanced} aria-labelledby="assignments-home-title">
    <div className="assignments-home-heading">
      <h2 id="assignments-home-title">Mes devoirs</h2>
      {onToggleGradebook && <Button variant="outline" onClick={onToggleGradebook}>Mon carnet de notes</Button>}
    </div>
    {creating && <AssignmentCreationPanel advanced={advanced} onCreate={(details) => { onCreate(details); setCreating(false); }} onCancel={() => setCreating(false)} />}
    {(!creating || !advanced) && <>
    {recent && summary && summary.count > 0 && onOpenVoiceNotebook && <section className="panel recent-notebook">
      <div><p className="eyebrow">Dernière session</p><h3>{recent.title}</h3>
        <span>{recent.classLabel && recent.classLabel + ' · '}{recent.assessmentDate && <>{assessmentDate(recent.assessmentDate)} · </>}{copyProgress(summary)}</span>
        <progress aria-label="Copies entièrement notées" max={summary.count} value={summary.completed} />
      </div>
      <div><Button disabled={disabled} onClick={() => onOpenVoiceNotebook(recent)}>Reprendre la dictée →</Button>
        {summary.active && <small>Dernière copie ouverte · {summary.active}</small>}</div>
    </section>}
    <div className="assignments-home-toolbar">
      <label className="assignments-search"><span aria-hidden="true">⌕</span><input type="search" aria-label="Rechercher un devoir" placeholder="Rechercher par nom ou classe…" value={query} onChange={(event) => { setPage(0); setQuery(event.target.value); }} /></label>
      <div className="assignments-filters" role="group" aria-label="Filtrer les devoirs">
        {filters.map(key =>
          <button type="button" key={key} className={filter === key ? 'active' : ''} aria-pressed={filter === key}
            onClick={() => { setPage(0); setFilter(key); }}>{filterLabels[key]}</button>)}
      </div>
      {!creating && <Button className="assignments-create-button" onClick={() => setCreating(true)} disabled={disabled}><CopyActionIcon name="add" /> Créer un devoir</Button>}
    </div>
    {filtered.length ? <div className="assignments-card-grid assignment-list" role="table" aria-label="Liste des devoirs">
      <div className="assignment-columns" role="row">
        {['Devoir', 'Date', 'Classe', 'Progression', 'Moyenne', 'Actions'].map(label => <strong key={label} role="columnheader">{label}</strong>)}
      </div>
      {filtered.slice(start, start + pageSize).map(({ profile, archivedCount, maximumPoints, ready, canEnter, progress }) => {
      const book = summaries.get(profile.id);
      const active = profile.id === activeAssignmentId;
      const copyCounts = countAssignmentCopies(backgroundJobs, profile.id);
      const processingCount = copyCounts.processing + (currentCopy?.assignmentId === profile.id && currentCopy.status === 'processing' ? 1 : 0);
      const reviewCount = copyCounts.toReview + (currentCopy?.assignmentId === profile.id && currentCopy.status === 'to-review' ? 1 : 0);
      const retryCount = copyCounts.toRetry;
      const pendingCount = copyCounts.pending + (currentCopy?.assignmentId === profile.id && currentCopy.status === 'to-do' ? 1 : 0);
      const totalCopies = archivedCount + copyCounts.active + (currentCopy?.assignmentId === profile.id ? 1 : 0);
      const statusLabel = retryCount ? 'À reprendre' : processingCount ? 'Corrections en cours' : reviewCount ? 'À réviser' : pendingCount ? 'À corriger' : archivedCount ? 'Corrections terminées' : ready ? 'Prêt à corriger' : 'En préparation';
      const openLabel = active ? 'Reprendre le devoir' : ready ? 'Ouvrir le devoir' : 'Configurer le devoir';
      const points = book?.max ?? maximumPoints;
      const management = <>
        <button type="button" className="secondary-button" onClick={() => onDuplicate(profile)} disabled={disabled} aria-label="Dupliquer sans les copies" title="Dupliquer sans les copies"><CopyActionIcon name="duplicate" /></button>
        <button type="button" className="secondary-button" onClick={() => onDelete(profile)} disabled={disabled} aria-label="Supprimer" title="Supprimer le devoir"><CopyActionIcon name="remove" /></button>
      </>;
      return <article role="row" className={active ? 'assignment-overview-card is-active' : 'assignment-overview-card'} key={profile.id}>
        <div role="rowheader" className="assignment-overview-title">
          <h3><button type="button" className="text-button" disabled={disabled} onClick={() => onOpen(profile)}
            aria-label={openLabel + ' · ' + profile.title}>{profile.title.trim() || 'Devoir sans titre'}</button></h3>
          <small>{[profile.kind === 'scientific-diagram' ? assignmentKindLabel(profile.kind) : '', `${points} ${points === 1 ? 'point' : 'points'}`].filter(Boolean).join(' · ')}</small>
          {profile.description && <small>{profile.description}</small>}
        </div>
        <span role="cell" className="assignment-date">{assessmentDate(profile.assessmentDate) ?? '—'}</span>
        <span role="cell">{profile.classLabel || profile.educationLevel || '—'}</span>
        <div role="cell">
          <span className="assignment-status" data-complete={advanced ? book?.finished : progress === 'complete'}>
            {!advanced ? progressLabels[progress] : book?.count ? `${book.completed}/${book.count}` : totalCopies ? statusLabel : canEnter ? 'Prêt' : 'À préparer'}
          </span>
          {!advanced && !!book?.count && <span className="assignment-count">{copyProgress(book)}</span>}
          {advanced && copyCounts.active > 0 && <small>{retryCount} à reprendre · {reviewCount} à réviser · {processingCount} en cours · {pendingCount} à corriger</small>}
        </div>
        <span role="cell">{book && book.average !== null ? `${format.format(book.average)}/${format.format(book.max)}` : '—'}</span>
        <div role="cell" className="assignment-row-actions">
          {canEnter && onOpenVoiceNotebook ? <Button variant="outline" onClick={() => onOpenVoiceNotebook(profile, book?.finished && !advanced)}
            disabled={disabled} aria-label={advanced ? 'Saisir les notes' : undefined}>
            {book?.finished && !advanced ? 'Résultats' : progress === 'entering' ? 'Continuer la saisie' : 'Saisir les notes'} <span aria-hidden="true">→</span>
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
    {advanced && activeAssignmentId && <div className="assignments-home-footer"><button type="button" className="text-button" onClick={onReturn} disabled={disabled}><CopyActionIcon name="back" />Retour au devoir actif</button></div>}
    </>}
  </section>;
}
