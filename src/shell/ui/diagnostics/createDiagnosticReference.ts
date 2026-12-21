import { validateDiagnosticReference, type ReferenceCriterionScore } from '../../../evaluation/domain/diagnosticReference.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function createDiagnosticReference({ diagnosticHistory, correctionProgress, teacherWorkspace }: Pick<WorkspaceBindings, 'diagnosticHistory' | 'correctionProgress' | 'teacherWorkspace'>) {
  const {
    currentTimingRecordId, setReferenceMessage, referenceScoreInputs, setReferenceScoreInputs,
  } = diagnosticHistory;
  const { timingHistory, setTimingHistory } = correctionProgress;
  const { rubric } = teacherWorkspace;

  function saveDiagnosticReference() {
    if (!currentTimingRecordId) {
      setReferenceMessage('Lancez un essai de diagnostic avant d’associer une référence à ses résultats.');
      return;
    }
    const existingReference = timingHistory.find((record) => record.id === currentTimingRecordId)?.referenceScores ?? [];
    const scores: ReferenceCriterionScore[] = rubric.criteria.flatMap((criterion) => {
      const raw = referenceScoreInputs[criterion.id] ?? existingReference.find((score) => score.criterionId === criterion.id)?.points.toString();
      return raw === undefined || raw.trim() === '' ? [] : [{ criterionId: criterion.id, points: Number(raw) }];
    });
    const validationResult = validateDiagnosticReference(scores, rubric);
    if (!validationResult.valid) {
      setReferenceMessage(validationResult.errors.join(' '));
      return;
    }
    const next = timingHistory.map((record) => record.id === currentTimingRecordId ? { ...record, referenceScores: scores } : record);
    setTimingHistory(next);
    setReferenceMessage('Correction de référence enregistrée. Les écarts par modèle sont maintenant calculés.');
  }

  function clearDiagnosticReference() {
    if (!currentTimingRecordId) return;
    setTimingHistory((current) => {
      const next = current.map((record) => {
        if (record.id !== currentTimingRecordId) return record;
        const { referenceScores: _referenceScores, ...withoutReference } = record;
        return withoutReference;
      });
      return next;
    });
    setReferenceScoreInputs({});
    setReferenceMessage('Référence retirée de cet essai. Les résultats restent consultables sans référence.');
  }

  return {
    saveDiagnosticReference, clearDiagnosticReference,
  };
}
