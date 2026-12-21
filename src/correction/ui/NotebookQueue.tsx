import type { BackgroundJobSummary } from '../domain/backgroundCorrection.ts';
import { countAssignmentCopies } from '../domain/copyOverview.ts';
import { Button } from '../../shared/ui/design-system/index.ts';

export function NotebookQueue({ jobs, assignmentId, onOpen }: {
  jobs: BackgroundJobSummary[];
  assignmentId: string;
  onOpen?: () => void;
}) {
  const counts = countAssignmentCopies(jobs, assignmentId);
  if (!counts.active) return null;
  const running = jobs.find(job => job.assignmentId === assignmentId && job.status === 'processing');
  const progress = running?.progress;
  const details = [
    counts.pending && counts.pending + ' en attente',
    counts.toReview && counts.toReview + ' à vérifier',
    counts.toRetry && counts.toRetry + ' à reprendre',
  ].filter(Boolean).join(' · ');
  return <div className="gb-queue">
    <div role="status">
      {running && progress && <><strong>En cours · {running.label || 'Copie sans nom'}</strong>
        <small>{running.phase === 'preparation' ? 'Préparation' : running.phase === 'reading'
          ? `Lecture · ${progress.completedPages}/${progress.totalPages} pages`
          : `${progress.completedCriteria}/${progress.totalCriteria} critères évalués`}</small></>}
      {details && <span>{details}</span>}
    </div>
    {onOpen && <Button variant="outline" onClick={onOpen}>Suivre</Button>}
  </div>;
}
