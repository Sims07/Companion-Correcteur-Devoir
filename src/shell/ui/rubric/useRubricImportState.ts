import { defaultQuestion } from '../useAssignmentWorkspace.ts';
import { useRef, useState } from 'react';
import type { DiagnosticModelResult } from '../../../correction/ports/aiProvider.ts';
import type { RubricImportProgress } from '../../../correction/ports/correctionWorkspace.ts';
import type { StatusTone } from '../../../shared/ui/design-system/index.ts';
import { useLaboratoryInput } from '../laboratory/useLaboratoryInput.ts';
import type { WorkspaceBindings } from '../workspaceBindings.ts';

export function useRubricImportState({ workspaceRoute, teacherWorkspace }: Pick<WorkspaceBindings, 'workspaceRoute' | 'teacherWorkspace'>) {
  const { inLaboratory } = workspaceRoute;
  const { initialAssignment } = teacherWorkspace;

  const [expandedCriterionId, setExpandedCriterionId] = useState<string | null>(null);
  const [rubricImportMessage, setRubricImportMessage] = useState('');
  const [rubricImportTone, setRubricImportTone] = useState<StatusTone>('success');
  const [rubricImportFileName, setRubricImportFileName] = useState('');
  const [rubricImportProgress, setRubricImportProgress] = useState<RubricImportProgress | null>(null);
  const [rubricImportEvents, setRubricImportEvents] = useState<string[]>([]);
  const [rubricImportVisionResponse, setRubricImportVisionResponse] = useState('');
  const [rubricImportAnalysisResponse, setRubricImportAnalysisResponse] = useState('');
  const [rubricImageImporting, setRubricImageImporting] = useState(false);
  const rubricImportAbortController = useRef<AbortController | null>(null);
  const rubricImportDiagnosticRuns = useRef<DiagnosticModelResult[]>([]);
  const [rubricFileImporting, setRubricFileImporting] = useState(false);
  const [question, setQuestion] = useLaboratoryInput(inLaboratory, () => initialAssignment.question, defaultQuestion);

  return {
    question, setExpandedCriterionId, setRubricImportMessage, setRubricImportFileName, setRubricImportEvents,
    setRubricImportVisionResponse, setRubricImportAnalysisResponse, setRubricImportProgress,
    setRubricFileImporting, setRubricImportTone, rubricImportAbortController, rubricImportDiagnosticRuns,
    setRubricImageImporting, setQuestion, rubricFileImporting, rubricImageImporting, rubricImportEvents,
    rubricImportProgress, rubricImportFileName, rubricImportVisionResponse, rubricImportAnalysisResponse,
    rubricImportMessage, rubricImportTone, expandedCriterionId,
  };
}
