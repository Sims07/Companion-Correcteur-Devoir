import { useState } from 'react';
import { Button, Dialog, StatusNotice } from '../../../shared/ui/design-system/index.ts';
import { configureIndividualBonus, individualBonusLabel, individualBonusPoints } from '../../domain/individualBonus.ts';
import { alignNotebookQuestions, mergePendingNotebookExtension } from '../../domain/notebookRoster.ts';
import { createNotebook, matchesNotebookSource, type NotebookQuestion } from '../../domain/voiceNotebook.ts';
import { withNotebookProgress } from '../../domain/voiceNotebookResults.ts';
import type { VoiceNotebookPort } from '../../ports/voiceNotebook.ts';

export function IndividualBonusEditor({ voice, assignmentId, questions, disabled }: {
  voice: VoiceNotebookPort; assignmentId: string; questions: NotebookQuestion[]; disabled: boolean;
}) {
  const [dialog, setDialog] = useState(false);
  const [openedRevision, setOpenedRevision] = useState<number | null>(null);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState('');
  let current;
  try { current = voice.load(assignmentId); } catch { /* The editor never overwrites unreadable data. */ }
  const enabled = current?.individualBonusEnabled;
  function open() {
    try {
      const loaded = voice.load(assignmentId);
      setOpenedRevision(loaded?.revision ?? null);
      setRemoving(Boolean(loaded?.individualBonusEnabled)); setError(''); setDialog(true);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  }
  function save(remove: boolean) {
    try {
      const previous = voice.load(assignmentId);
      if ((previous?.revision ?? null) !== openedRevision) throw new Error('Le carnet a changé. Fermez puis rouvrez le bonus individuel.');
      const book = previous ? alignNotebookQuestions(previous, questions) : createNotebook(assignmentId, questions);
      if (!matchesNotebookSource(book, questions)) throw new Error('Enregistrez le barème avant de modifier le bonus.');
      const next = configureIndividualBonus(book, !remove);
      if (next !== book) voice.save(mergePendingNotebookExtension(book, withNotebookProgress(book, next), previous?.revision ?? null), previous?.revision ?? null);
      setDialog(false); setError('');
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  }
  return <section className="ds-action-group simple-rubric-tools" aria-label="Bonus individuel">
    {enabled && <span><strong>{individualBonusLabel}</strong> · hors total du barème</span>}
    <Button variant="outline" disabled={disabled} onClick={open}>{!enabled ? 'Ajouter un bonus individuel' : 'Retirer le bonus individuel'}</Button>
    {!dialog && error && <StatusNotice tone="error">{error}</StatusNotice>}
    {dialog && <Dialog title={removing ? 'Retirer le bonus individuel ?' : 'Bonus individuel'} onClose={() => setDialog(false)}
      actions={<><Button variant="secondary" onClick={() => setDialog(false)}>Annuler</Button>
        {removing ? <Button variant="danger" disabled={disabled} onClick={() => save(true)}>Retirer définitivement</Button> :
          <Button disabled={disabled} onClick={() => save(false)}>Enregistrer le bonus</Button>}</>}>
      {removing ? <p>Les {current?.copies.filter(copy => individualBonusPoints(copy) > 0).length ?? 0} bonus attribués seront effacés. Les autres points restent inchangés.</p> : <>
        <p>Le bonus vaut 0 par défaut, même pour les copies déjà notées. Attribuez librement des points aux étudiants concernés, sans maximum à définir. Le barème reste inchangé et le bonus individuel ne peut pas faire dépasser la note maximale du devoir.</p>
      </>}
      {error && <StatusNotice tone="error">{error}</StatusNotice>}
    </Dialog>}
  </section>;
}
