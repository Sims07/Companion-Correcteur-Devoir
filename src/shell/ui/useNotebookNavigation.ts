import type { GradebookSelection } from '../../correction/domain/gradebook.ts';
import { useState } from 'react';
import { parseBrowserPage } from '../domain/browserNavigation.ts';

export function useNotebookNavigation() {
  const [startWithResults, setStartWithResults] = useState<boolean | 'scale'>(false);
  const [savingNotebookDraft, setSavingNotebookDraft] = useState(false);
  const [notebookSession, setNotebookSession] = useState<string | undefined>(() => {
    const page = parseBrowserPage(window.location.hash);
    return page?.kind === 'teacher' && page.notebook ? page.assignmentId : undefined;
  });
  const [returnCorrectionId, setReturnCorrectionId] = useState<string>();
  const [lastNotebookId, setLastNotebookId] = useState<string>();
  const [voiceNotebookAssignmentId, setVoiceNotebookAssignmentId] = useState<string | null>(null);
  const [expertGradebook, setExpertGradebook] = useState(Boolean(notebookSession));
  const [gradebookSelection, setGradebookSelection] = useState<GradebookSelection>();
  return {
    startWithResults, setStartWithResults, savingNotebookDraft, setSavingNotebookDraft,
    notebookSession, setNotebookSession, returnCorrectionId, setReturnCorrectionId,
    lastNotebookId, setLastNotebookId, voiceNotebookAssignmentId, setVoiceNotebookAssignmentId,
    expertGradebook, setExpertGradebook, gradebookSelection, setGradebookSelection,
  };
}
