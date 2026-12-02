import { CopyActionIcon } from './CopyActionIcon.tsx';
import { useEffect, useState, type KeyboardEvent } from 'react';
import { Button } from '../../../shared/ui/design-system/components/Button.tsx';
import { TextInput } from '../../../shared/ui/design-system/components/TextInput.tsx';

export interface CopyReviewHeaderProps {
  studentLabel: string;
  onStudentLabelChange: (value: string) => void;
  position: number;
  totalCopies: number;
  status: 'En attente' | 'Analyse en cours' | 'À vérifier' | 'À reprendre' | 'Corrigée';
  score: number | null;
  scoreIncomplete?: boolean;
  maximumPoints: number;
  isFinalized: boolean;
  copies?: ReadonlyArray<{ id: string; label: string; status: string; score?: string | null }>;
  activeCopyId?: string | null;
  onChooseCopy?: (id: string) => void;
  navigationDisabled?: boolean;
  canPrevious: boolean;
  canNext: boolean;
  previousLabel?: string | null;
  nextLabel?: string | null;
  onPrevious: () => void;
  onNext: () => void;
}

function Chevron({ direction }: { direction: 'left' | 'right' }) {
  return <svg aria-hidden="true" viewBox="0 0 20 20" width="16" height="16" fill="none">
    <path d={direction === 'left' ? 'm12 4-6 6 6 6' : 'm8 4 6 6-6 6'} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}

export function CopyReviewHeader({
  studentLabel, onStudentLabelChange, position, totalCopies, status, score, scoreIncomplete = false, maximumPoints,
  isFinalized, canPrevious, canNext, previousLabel, nextLabel,
  onPrevious, onNext, copies, activeCopyId, onChooseCopy, navigationDisabled,
}: CopyReviewHeaderProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [draftName, setDraftName] = useState(studentLabel);
  const previousTitle = previousLabel ? 'Copie précédente : ' + previousLabel : 'Aucune copie précédente';
  const nextTitle = nextLabel ? 'Copie suivante : ' + nextLabel : 'Aucune copie suivante';
  // Queued/running copies are not graded, even if a draft score is zero.
  const gradeAvailable = score !== null && status !== 'En attente' && status !== 'Analyse en cours';
  const gradeLabel = status === 'Analyse en cours' ? 'Évaluation en cours' : status === 'À reprendre' ? 'Note indisponible' : 'Note à venir';
  const gradeCaption = isFinalized ? 'Note enregistrée' : scoreIncomplete ? 'Note partielle · à vérifier' : 'Note proposée';

  // Reset an unfinished edit when navigating to a different copy.
  useEffect(() => {
    setIsEditing(false);
    setDraftName(studentLabel);
  }, [position, activeCopyId, studentLabel]);

  const saveName = () => {
    const nextName = draftName.trim();
    if (nextName !== studentLabel) onStudentLabelChange(nextName);
    setIsEditing(false);
  };
  const handleNameKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      saveName();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setDraftName(studentLabel);
      setIsEditing(false);
    }
  };

  return (
    <section className="copy-review-header" aria-label="Vérification de la copie">
      <div className="copy-review-header-main">
        <div className="copy-review-student-name">
          <div className="copy-review-identity-title">
            {isEditing ? (
              <TextInput id="student-label" autoFocus className="copy-review-name-input"
                aria-label="Nom de l’étudiant" value={draftName} placeholder="Étudiant à identifier"
                onChange={(event) => setDraftName(event.target.value)}
                onBlur={saveName} onKeyDown={handleNameKeyDown} />
            ) : (
              <>
                <h2 title={studentLabel || 'Étudiant à identifier'}>{studentLabel.trim() || 'Étudiant à identifier'}</h2>
                <Button variant="secondary" className="copy-review-edit-button" aria-label="Modifier le nom de l’étudiant"
                  title="Modifier le nom de l’étudiant" onClick={() => { setDraftName(studentLabel); setIsEditing(true); }}>
                  <CopyActionIcon name="edit" />
                </Button>
              </>
            )}
          </div>
          <span className={'copy-review-status ' + (isFinalized ? 'is-completed' : 'needs-attention')}>{status}</span>
        </div>
        <div className="copy-review-header-actions">
          <nav className="copy-review-position" aria-label="Parcourir les copies">
            <Button variant="secondary" aria-label="Copie précédente" title={previousTitle} disabled={!canPrevious || navigationDisabled} onClick={onPrevious}>
              <Chevron direction="left" />
            </Button>
            <span className="copy-review-picker">
              <span className="copy-review-position-label" aria-label={`Copie ${position} sur ${totalCopies}`}>Copie {position} / {totalCopies}</span>
              {copies?.length && onChooseCopy ? <>
                <span aria-hidden="true">▾</span>
                <select aria-label={`Choisir une copie · Copie ${position} sur ${totalCopies}`}
                  value={activeCopyId ?? ''} disabled={navigationDisabled}
                  onChange={(event) => onChooseCopy(event.target.value)}>
                  {copies.map((copy) => <option key={copy.id} value={copy.id}>
                    {[copy.label, copy.status, copy.score].filter(Boolean).join(' · ')}
                  </option>)}
                </select>
              </> : null}
            </span>
            <Button variant="secondary" aria-label="Copie suivante" title={nextTitle} disabled={!canNext || navigationDisabled} onClick={onNext}>
              <Chevron direction="right" />
            </Button>
          </nav>
          <div className="copy-review-grade" aria-label="Note de la copie">
            <span className="copy-review-grade-caption">{gradeAvailable ? gradeCaption : 'Évaluation'}</span>
            <strong className="copy-review-header-score">{gradeAvailable
              ? `${score!.toLocaleString('fr-FR')} / ${maximumPoints.toLocaleString('fr-FR')}`
              : gradeLabel}</strong>
          </div>
        </div>
      </div>
    </section>
  );
}
