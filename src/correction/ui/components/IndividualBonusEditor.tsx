import { useId, useState } from 'react';
import { Button, Dialog, Field, StatusNotice, TextInput } from '../../../shared/ui/design-system/index.ts';
import { configureIndividualBonus, individualBonusLabel, validIndividualBonus, individualBonusPoints } from '../../domain/individualBonus.ts';
import { alignNotebookQuestions, mergePendingNotebookExtension } from '../../domain/notebookRoster.ts';
import { createNotebook, matchesNotebookSource, type NotebookQuestion } from '../../domain/voiceNotebook.ts';
import { withNotebookProgress } from '../../domain/voiceNotebookResults.ts';
import type { VoiceNotebookPort } from '../../ports/voiceNotebook.ts';

export function IndividualBonusEditor({ voice, assignmentId, questions, disabled }: {
  voice: VoiceNotebookPort; assignmentId: string; questions: NotebookQuestion[]; disabled: boolean;
}) {
  const id = useId();
  const [dialog, setDialog] = useState(false);
  const [openedRevision, setOpenedRevision] = useState<number | null>(null);
  const [value, setValue] = useState('1');
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState('');
  let current;
  try { current = voice.load(assignmentId); } catch { /* The editor never overwrites unreadable data. */ }
  const maximum = current?.individualBonusMax;
  const parsed = Number(value.trim().replace(',', '.'));
  const ready = /^\d+(?:[,.]\d{1,3})?$/.test(value.trim()) && parsed > 0 && validIndividualBonus(parsed, 10000);
  function open() {
    try {
      const loaded = voice.load(assignmentId);
      setOpenedRevision(loaded?.revision ?? null);
      setValue(String(loaded?.individualBonusMax ?? 1).replace('.', ','));
      setRemoving(false); setError(''); setDialog(true);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  }
  function save(remove: boolean) {
    try {
      const previous = voice.load(assignmentId);
      if ((previous?.revision ?? null) !== openedRevision) throw new Error('Le carnet a changé. Fermez puis rouvrez le bonus individuel.');
      const book = previous ? alignNotebookQuestions(previous, questions) : createNotebook(assignmentId, questions);
      if (!matchesNotebookSource(book, questions)) throw new Error('Enregistrez le barème avant de modifier le bonus.');
      const next = configureIndividualBonus(book, remove ? null : parsed);
      if (next !== book) voice.save(mergePendingNotebookExtension(book, withNotebookProgress(book, next), previous?.revision ?? null), previous?.revision ?? null);
      setDialog(false); setError('');
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  }
  return <section className="ds-action-group simple-rubric-tools" aria-label="Bonus individuel">
    {maximum !== undefined && <span><strong>{individualBonusLabel}</strong> · jusqu’à {maximum.toLocaleString('fr-FR')} pt · hors total du barème</span>}
    <Button variant="outline" disabled={disabled} onClick={open}>{maximum === undefined ? 'Ajouter un bonus individuel' : 'Modifier le bonus individuel'}</Button>
    {!dialog && error && <StatusNotice tone="error">{error}</StatusNotice>}
    {dialog && <Dialog title={removing ? 'Retirer le bonus individuel ?' : 'Bonus individuel'} onClose={() => setDialog(false)}
      actions={<><Button variant="secondary" onClick={() => setDialog(false)}>Annuler</Button>
        {removing ? <Button variant="danger" disabled={disabled} onClick={() => save(true)}>Retirer définitivement</Button> :
          <Button disabled={disabled || !ready} onClick={() => save(false)}>Enregistrer le bonus</Button>}</>}>
      {removing ? <p>Les {current?.copies.filter(copy => individualBonusPoints(copy) > 0).length ?? 0} bonus attribués seront effacés. Les autres points restent inchangés.</p> : <>
        <Field label="Points maximum du bonus" htmlFor={id} hint="Trois décimales au plus.">
          <TextInput id={id} inputMode="decimal" autoFocus maxLength={8} value={value} onChange={event => setValue(event.currentTarget.value)} />
        </Field>
        <p>Le bonus vaut 0 par défaut, même pour les copies déjà notées. Attribuez-le uniquement aux étudiants concernés. Il n’augmente pas le total du barème et n’est pas évalué par l’IA ; la note ne dépasse pas le maximum grâce à ce bonus.</p>
        {maximum !== undefined && <Button variant="quiet" onClick={() => setRemoving(true)}>Retirer le bonus individuel</Button>}
      </>}
      {error && <StatusNotice tone="error">{error}</StatusNotice>}
    </Dialog>}
  </section>;
}
