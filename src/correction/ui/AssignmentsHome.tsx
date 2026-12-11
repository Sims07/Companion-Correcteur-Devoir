import { CopyActionIcon } from './components/CopyActionIcon.tsx';
import { useState } from 'react';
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
  currentCopy: { assignmentId: string; status: 'to-do' | 'processing' | 'to-review' } | null;
  assignments: AssignmentCardProfile[];
  activeAssignmentId: string;
  archivedCorrections: ArchivedCopy[];
  backgroundJobs: BackgroundJobSummary[];
  onCreate: (details: NewAssignmentDetails) => void;
  onDuplicate: (profile: AssignmentCardProfile) => void;
  onOpen: (profile: AssignmentCardProfile) => void;
  onOpenVoiceNotebook?: (profile: AssignmentCardProfile) => void;
  onDelete: (profile: AssignmentCardProfile) => void;
  onReturn: () => void;
  disabled: boolean;
};
type Filter = 'all' | 'with-copies' | 'to-prepare';

export function AssignmentsHome({ assignments, activeAssignmentId, archivedCorrections, backgroundJobs, currentCopy, onCreate, onDuplicate, onOpen, onOpenVoiceNotebook, onDelete, onReturn, disabled }: Props) {
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const assignmentIdsWithCopies = [...backgroundJobs.filter((job) => job.status !== 'completed').map((job) => job.assignmentId), ...(currentCopy ? [currentCopy.assignmentId] : [])];
  const overview = getAssignmentOverview(assignments, archivedCorrections, query, filter, assignmentIdsWithCopies);
  const { cards, correctionCount, preparationCount } = overview;

  return <section className="assignments-home" aria-labelledby="assignments-home-title">
    <div className="assignments-home-heading">
      <div><p className="eyebrow">ESPACE ENSEIGNANT</p><h2 id="assignments-home-title">Mes devoirs</h2><p>Retrouvez vos évaluations, reprenez une correction ou préparez un nouveau devoir.</p></div>
      {!creating && <button type="button" className="primary-button assignments-create-button" onClick={() => setCreating(true)} disabled={disabled}><CopyActionIcon name="add" /> Créer un devoir</button>}
    </div>
    {creating ? <AssignmentCreationPanel onCreate={(details) => { onCreate(details); setCreating(false); }} onCancel={() => setCreating(false)} /> : <>
    <div className="assignments-home-toolbar">
      <label className="assignments-search"><span aria-hidden="true">⌕</span><input type="search" aria-label="Rechercher un devoir" placeholder="Rechercher par nom, formation…" value={query} onChange={(event) => setQuery(event.target.value)} /><kbd>⌘ K</kbd></label>
      <div className="assignments-filters" role="group" aria-label="Filtrer les devoirs">
        <button type="button" className={filter === 'all' ? 'active' : ''} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>Tous <span>{assignments.length}</span></button>
        <button type="button" className={filter === 'with-copies' ? 'active' : ''} aria-pressed={filter === 'with-copies'} onClick={() => setFilter('with-copies')}>Avec copies <span>{correctionCount}</span></button>
        <button type="button" className={filter === 'to-prepare' ? 'active' : ''} aria-pressed={filter === 'to-prepare'} onClick={() => setFilter('to-prepare')}>À préparer <span>{preparationCount}</span></button>
      </div>
    </div>
    {cards.length ? <div className="assignments-card-grid">{cards.map(({ profile, archivedCount, maximumPoints, ready }) => {
      const active = profile.id === activeAssignmentId;
      const copyCounts = countAssignmentCopies(backgroundJobs, profile.id);
      const processingCount = copyCounts.processing + (currentCopy?.assignmentId === profile.id && currentCopy.status === 'processing' ? 1 : 0);
      const reviewCount = copyCounts.toReview + (currentCopy?.assignmentId === profile.id && currentCopy.status === 'to-review' ? 1 : 0);
      const retryCount = copyCounts.toRetry;
      const pendingCount = copyCounts.pending + (currentCopy?.assignmentId === profile.id && currentCopy.status === 'to-do' ? 1 : 0);
      const totalCopies = archivedCount + copyCounts.active + (currentCopy?.assignmentId === profile.id ? 1 : 0);
      const statusLabel = retryCount ? 'À reprendre' : processingCount ? 'Corrections en cours' : reviewCount ? 'À réviser' : pendingCount ? 'À corriger' : archivedCount ? 'Corrections terminées' : ready ? 'Prêt à corriger' : 'En préparation';
      return <article className={active ? 'assignment-overview-card is-active' : 'assignment-overview-card'} key={profile.id}>
        <div className="assignment-overview-top"><span className="assignment-overview-icon" aria-hidden="true">▤</span><span className={totalCopies ? 'assignment-status has-corrections' : ready ? 'assignment-status ready' : 'assignment-status preparing'}>{statusLabel}</span></div>
        <div className="assignment-overview-title"><h3>{profile.title.trim() || 'Devoir sans titre'}</h3>{active && <span className="assignment-active-label">Actif</span>}</div>
        <p className="assignment-overview-meta">{[assignmentKindLabel(profile.kind), profile.classLabel || profile.educationLevel || 'Formation non renseignée',
          /^\d{4}-\d{2}-\d{2}$/.test(profile.assessmentDate ?? '') ? profile.assessmentDate?.split('-').reverse().join('/') : ''].filter(Boolean).join(' · ')}</p>
        {profile.description && <p className="assignment-overview-description">{profile.description}</p>}
        <div className="assignment-overview-stats"><strong>{totalCopies}</strong><span>copie(s)</span><span className="assignment-stat-separator">·</span><span>{profile.rubric.criteria.length} critères</span><span className="assignment-stat-separator">·</span><span>{maximumPoints} points</span></div>
        {copyCounts.active > 0 && <p className="assignment-overview-activity">{retryCount} à reprendre · {reviewCount} à réviser · {processingCount} en cours · {pendingCount} à corriger</p>}
        <div className="assignment-overview-actions" role="group" aria-label={'Actions pour ' + profile.title}>
          <button type="button" className="assignment-open-button" onClick={() => onOpen(profile)} disabled={disabled}><CopyActionIcon name="open" />{active ? 'Reprendre le devoir' : ready ? 'Ouvrir le devoir' : 'Configurer le devoir'}</button>
          <button type="button" className="secondary-button" onClick={() => onDuplicate(profile)} disabled={disabled} aria-label="Dupliquer sans les copies" title="Dupliquer sans les copies"><CopyActionIcon name="duplicate" /></button>
          <button type="button" className="secondary-button" onClick={() => onDelete(profile)} disabled={disabled || assignments.length <= 1} aria-label="Supprimer" title="Supprimer le devoir"><CopyActionIcon name="remove" /></button>
        </div>
        {onOpenVoiceNotebook && <div>
          <button type="button" className="secondary-button" onClick={() => onOpenVoiceNotebook(profile)}
            disabled={disabled || !validNotebookQuestions(profile.rubric.criteria.map(({ id, title, maxPoints }) => ({ id, label: title, maxPoints })))}>
            Carnet de correction <small> · Pilote</small>
          </button>
        </div>}
      </article>;
    })}</div> : <div className="assignments-empty"><span aria-hidden="true">⌕</span><h3>Aucun devoir trouvé</h3><p>Modifiez votre recherche ou créez un nouveau devoir.</p><button type="button" className="secondary-button" onClick={() => { setQuery(''); setFilter('all'); }}>Effacer les filtres</button></div>}
    <div className="assignments-home-footer"><button type="button" className="text-button" onClick={onReturn} disabled={disabled}><CopyActionIcon name="back" />Retour au devoir actif</button></div>
    </>}
  </section>;
}
