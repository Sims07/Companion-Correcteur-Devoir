import { useState } from 'react';
import { Button, Dialog, Field, StatusNotice, TextArea } from '../../../shared/ui/design-system/index.ts';
import { alignNotebookQuestions, editRoster, mergePendingNotebookExtension } from '../../domain/notebookRoster.ts';
import { createNotebook, type Notebook, type NotebookQuestion } from '../../domain/voiceNotebook.ts';
import type { VoiceNotebookPort } from '../../ports/voiceNotebook.ts';

export function RosterEditor({ voice, assignmentId, questions, disabled, count }: {
  voice: VoiceNotebookPort; assignmentId: string; questions: NotebookQuestion[]; disabled: boolean; count: number;
}) {
  const [draft, setDraft] = useState<{ book: Notebook; revision: number | null; text: string }>();
  const [error, setError] = useState('');
  const [savedCount, setSavedCount] = useState<number>();
  function open() {
    try {
      const current = voice.load(assignmentId);
      const book = current ? alignNotebookQuestions(current, questions) : createNotebook(assignmentId, questions);
      setDraft({ book, revision: current?.revision ?? null, text: book.copies.map(copy => copy.label).join('\n') });
      setError('');
    } catch (reason) { setError(String(reason)); }
  }
  function close() { setDraft(undefined); setError(''); }
  function save() {
    if (!draft) return;
    try {
      const next = mergePendingNotebookExtension(draft.book, editRoster(draft.book, draft.text, () => crypto.randomUUID()), draft.revision);
      voice.save(next, draft.revision);
      setSavedCount(next.copies.length);
      close();
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  }
  const total = savedCount ?? count;
  return <div className="ds-action-group rubric-roster">
    <strong role="status">{total} élève{total === 1 ? '' : 's'}</strong>
    <Button variant="quiet" disabled={disabled} onClick={open}>{total ? 'Modifier la liste' : 'Ajouter des élèves'}</Button>
    {error && !draft && <StatusNotice tone="error">{error}</StatusNotice>}
    {draft && <Dialog title="Liste des élèves" onClose={close} actions={<>
      <Button variant="secondary" onClick={close}>Annuler</Button>
      <Button disabled={disabled} onClick={save}>Enregistrer la liste</Button>
    </>}>
      <Field label="Un élève par ligne" htmlFor="roster-names" hint="Vous pouvez coller une colonne Excel. Les copies déjà notées sont protégées.">
        <TextArea autoFocus id="roster-names" rows={10} value={draft.text}
          onChange={event => { setDraft({ ...draft, text: event.currentTarget.value }); setError(''); }} />
      </Field>
      {error && <StatusNotice tone="error">{error}</StatusNotice>}
    </Dialog>}
  </div>;
}
