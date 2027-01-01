import { useId, useRef, useState, type ReactNode } from 'react';
import { Button, Dialog, Field, StatusNotice, TextArea, TextInput } from '../../../shared/ui/design-system/index.ts';
import { normalizeGradeScore, sumGradeScores } from '../../../shared/domain/scorePrecision.ts';
import type { RubricCriterion, RubricSubcriterion } from '../../domain/rubric.ts';
import { notebookQuestions } from '../../domain/notebookRoster.ts';
import { notebookQuestionNumberIssues } from '../../domain/voiceNotebook.ts';
import { NotebookFrame, NotebookTabs } from '../NotebookTabs.tsx';
import type { AssessmentType, locationOf } from '../../domain/gradebook.ts';
import { RubricDictation, type RubricVoice } from './RubricDictation.tsx';
import './SimpleRubricPanel.css';

function LockedMaximum({ value, pending }: { value: number; pending?: boolean }) {
  return <span className="simple-rubric-locked-maximum">
    {!pending && Number.isFinite(value) ? value.toLocaleString('fr-FR') : '—'}
  </span>;
}

function blankQuestion(): RubricCriterion {
  return { id: `criterion-${crypto.randomUUID()}`, title: '', description: '', maxPoints: 1 };
}

type Props = {
  notebook?: { context: ReturnType<typeof locationOf>; onReturn: () => void; identity: ReactNode; actions?: ReactNode;
    onChangeCategory?: (value: AssessmentType | undefined) => boolean };
  dictation?: RubricVoice;
  criteria: readonly RubricCriterion[];
  importer: ReactNode;
  disabled: boolean;
  locked: boolean;
  canOpenNotebook: boolean;
  onReplace: (criteria: RubricCriterion[]) => void;
  onEdit: (id: string, patch: Pick<Partial<RubricCriterion>, 'title' | 'maxPoints' | 'questionNumber'>) => void;
  onRemove: (id: string) => void;
  roster?: ReactNode;
  individualBonus?: ReactNode;
  onResults?: () => void;
  onAdjustScale?: () => void;
  onAppendQuestion?: (question: Pick<RubricCriterion, 'title' | 'description' | 'maxPoints'>) => void;
  details?: ReactNode;
  onCorrectCopies?: () => void;
  onOpenNotebook?: () => void;
};

export function SimpleRubricPanel({ notebook, dictation, roster, individualBonus, onResults, onAdjustScale, onAppendQuestion, details, criteria, importer, disabled: externalBusy, locked, canOpenNotebook, onReplace, onEdit: editExisting, onRemove, onCorrectCopies, onOpenNotebook }: Props) {
  const title = useId();
  const numberFeedback = useId();
  const appendId = useId();
  const [append, setAppend] = useState<{ title: string; description: string; points: string }>();
  const [appendError, setAppendError] = useState('');
  const appendPoints = Number(append?.points.trim().replace(',', '.'));
  const readyToAppend = Boolean(append?.title.trim() && /^\d+(?:[,.]\d{1,3})?$/.test(append.points.trim())
    && appendPoints > 0 && appendPoints <= 10000);
  function confirmAppend() {
    if (!append || !onAppendQuestion || !readyToAppend || disabled) return;
    try {
      onAppendQuestion({ title: append.title.trim(), description: append.description.trim(), maxPoints: normalizeGradeScore(appendPoints) });
      setAppend(undefined);
    } catch (reason) {
      setAppendError(reason instanceof Error ? reason.message : 'Impossible d’ajouter la question.');
    }
  }
  const [dictating, setDictating] = useState(false);
  const [changed, setChanged] = useState<readonly RubricCriterion[]>([]);
  const disabled = externalBusy || dictating;
  // Keep the same row key when typing the first character, without saving an untouched question.
  const [draft, setDraft] = useState(blankQuestion);
  const virtual = !criteria.length && !locked;
  const rows = virtual ? [draft] : criteria;
  const onEdit: Props['onEdit'] = (id, patch) => {
    if (!virtual) return editExisting(id, patch);
    onReplace([{ ...draft, ...patch }]);
    setDraft(blankQuestion());
  };
  function updateChildren(criterion: RubricCriterion, children: RubricSubcriterion[]) {
    onReplace(rows.map(row => row.id !== criterion.id ? row : {
      ...row, subcriteria: children, expectedElements: undefined,
      maxPoints: children.length ? sumGradeScores(children.map(item => item.maxPoints)) : row.maxPoints,
      pointsPending: undefined,
    }));
    if (virtual) setDraft(blankQuestion());
  }
  const [editing, setEditing] = useState<string | null>(null);
  const addedIndex = useRef<number | null>(null);
  const addedChildId = useRef<string | null>(null);
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const removing = criteria.find(({ id }) => id === removeId);
  const incomplete = criteria.some(q => q.pointsPending);
  const total = sumGradeScores(criteria.map(({ maxPoints }) => maxPoints));
  const numberIssues = onOpenNotebook && !canOpenNotebook ? notebookQuestionNumberIssues(notebookQuestions(criteria)) : [];
  const invalidNumbers = new Set(numberIssues.map(issue => issue.id));
  const numberState = (id: string) => invalidNumbers.has(id) ? { 'aria-invalid': true, 'aria-describedby': numberFeedback } : {};
  function addQuestion() {
    addedIndex.current = rows.length;
    const next = blankQuestion();
    if (rows.some(row => row.subcriteria?.length)) setEditing(next.id);
    onReplace([...rows, next]);
    if (virtual) setDraft(blankQuestion());
  }
  const numberField = (criterion: RubricCriterion, index: number) => <TextInput
    aria-label={`Numéro de la question ${index + 1}`} maxLength={15} {...numberState(criterion.id)}
    value={criterion.questionNumber ?? (criterion.subcriteria?.length ? '' : String(index + 1))}
    placeholder={criterion.subcriteria?.length ? '—' : undefined} disabled={disabled || locked}
    onChange={event => onEdit(criterion.id, { questionNumber: criterion.subcriteria?.length && !event.currentTarget.value.trim() ? undefined : event.currentTarget.value })} />;
  const titleField = (criterion: RubricCriterion, index: number, focus: boolean) => <TextInput
    aria-label={`Intitulé de la question ${index + 1}`} data-empty-rubric={virtual ? '' : undefined}
    aria-invalid={changed.includes(criterion) && !criterion.title.trim()} autoFocus={focus} value={criterion.title}
    disabled={disabled || locked} maxLength={320} placeholder="Intitulé de la question"
    ref={node => { if (node && addedIndex.current === index) { addedIndex.current = null; node.focus(); } }}
    onChange={event => onEdit(criterion.id, { title: event.currentTarget.value })} />;
  const maximumField = (criterion: RubricCriterion, index: number) => locked
    ? <LockedMaximum value={criterion.maxPoints} pending={criterion.pointsPending} />
    : <TextInput
    aria-label={`Points max. question ${index + 1}`} type="number" min={0} max={10000} step="0.001"
    disabled={disabled || locked} aria-invalid={criterion.pointsPending} value={!criterion.pointsPending && Number.isFinite(criterion.maxPoints) ? criterion.maxPoints : ''}
    onChange={event => onEdit(criterion.id, { maxPoints: event.currentTarget.value === '' ? 0 : event.currentTarget.valueAsNumber })} />;
  const addChild = (criterion: RubricCriterion, index: number) => <Button variant="quiet"
    disabled={disabled || locked || (criterion.subcriteria?.length ?? 0) >= 100}
    aria-label={`Ajouter une sous-question à la question ${index + 1}`}
    onClick={() => {
      const id = `subcriterion-${crypto.randomUUID()}`;
      addedChildId.current = id;
      updateChildren(criterion, [...criterion.subcriteria ?? [], { id, title: '', description: '',
        maxPoints: criterion.subcriteria?.length ? 0 : criterion.maxPoints }]);
    }}>Ajouter une sous-question</Button>;
  const removeQuestion = (criterion: RubricCriterion, index: number) => <Button variant="quiet"
    disabled={disabled || locked} aria-label={`Supprimer la question ${index + 1}`}
    onClick={() => setRemoveId(criterion.id)}>Supprimer</Button>;
  const panel = <section className="panel simple-rubric" aria-label="Questions et points">
    <h2 id={title} tabIndex={-1}>Barème</h2>
    {locked ? <div className="ds-action-group">
      <p>Des notes sont déjà saisies. Les questions existantes sont verrouillées pour conserver les notes.{!onAdjustScale && ' Pour modifier les points, utilisez « Ajuster le barème » dans les résultats détaillés.'}</p>
      {onAppendQuestion && <Button variant="secondary" disabled={disabled || criteria.length >= 100}
        onClick={() => { setAppendError(''); setAppend({ title: '', description: '', points: '1' }); }}>Ajouter une question</Button>}
      {onAdjustScale && <Button variant="outline" disabled={disabled} onClick={onAdjustScale}>Ajuster le barème</Button>}
    </div> : <>
      <div className="ds-action-group simple-rubric-tools">
        <Button variant="secondary" disabled={disabled || criteria.length >= 100} onClick={addQuestion}>+ Ajouter une question</Button>
        {criteria.length > 0 && <Button variant="quiet" disabled={disabled}
          onClick={() => setConfirmClear(true)}>Supprimer toutes les questions</Button>}
      </div>
      {!dictating && importer}
      <div className="ds-action-group simple-rubric-dictation">
        <RubricDictation config={dictation} criteria={criteria} disabled={externalBusy || !!removeId || confirmClear}
          onBusy={setDictating} onReplace={next => {
            setChanged(next.filter((row, i) => row !== criteria[i]));
            onReplace(next);
          }} />
      </div>
    </>}
    {rows.some(row => row.subcriteria?.length) ? <div className="simple-rubric-groups">
      {rows.map((criterion, index) => {
        const children = criterion.subcriteria ?? [];
        const grouped = children.length > 0;
        const number = criterion.questionNumber ?? (grouped ? '' : String(index + 1));
        const subtitle = number ? `Question ${number}` : grouped ? 'Partie' : `Question ${index + 1}`;
        const opened = editing === criterion.id;
        return <section className={`simple-rubric-question${grouped ? ' is-group' : ''}`} key={criterion.id}
          aria-label={criterion.title.trim() || subtitle}>
          <div className="simple-rubric-group-header">
            <div className="simple-rubric-group-title"><p>{subtitle}{grouped && ` · ${children.length} sous-question${children.length === 1 ? '' : 's'}`}</p>
              <h3>{criterion.title.trim() || 'Question sans intitulé'}</h3></div>
            <div className="simple-rubric-group-actions">
              {grouped ? <output className="simple-rubric-subtotal" aria-label={`Sous-total · ${criterion.title || subtitle}`}>
                Sous-total : {sumGradeScores(children.map(child => child.maxPoints)).toLocaleString('fr-FR')} pts
              </output> : locked ? <span className="simple-rubric-standalone-points">Points max.
                {maximumField(criterion, index)}
              </span> : <label className="simple-rubric-standalone-points">Points max.
                {maximumField(criterion, index)}
              </label>}
              {!locked && <Button variant="quiet" disabled={disabled} aria-expanded={opened}
                onClick={() => setEditing(opened ? null : criterion.id)}>{opened ? 'Fermer' : 'Modifier la question'}</Button>}
            </div>
          </div>
          {opened && !locked && <div className="simple-rubric-group-editor">
            <label>N° {numberField(criterion, index)}</label>
            <label>Intitulé {titleField(criterion, index, true)}</label>
            {!grouped && addChild(criterion, index)}
            {removeQuestion(criterion, index)}
          </div>}
          {grouped && <div className="simple-rubric-group-body">
            <table aria-label={`Sous-questions · ${criterion.title || subtitle}`}>
              <thead><tr><th scope="col">N°</th><th scope="col">Sous-question</th><th scope="col">Points max.</th>
                {!locked && <th scope="col"><span className="visually-hidden">Actions</span></th>}</tr></thead>
              <tbody>{children.map((child, childIndex) => {
                const childNumber = child.questionNumber ?? `${criterion.questionNumber || index + 1}.${childIndex + 1}`;
                const updateChild = (patch: Partial<RubricSubcriterion>) => updateChildren(criterion,
                  children.map(item => item.id === child.id ? { ...item, ...patch } : item));
                return <tr key={child.id}>
                  <th scope="row"><TextInput aria-label={`Numéro de la sous-question ${index + 1}.${childIndex + 1}`}
                    value={childNumber} maxLength={15} disabled={disabled || locked} {...numberState(JSON.stringify([criterion.id, child.id]))}
                    onChange={event => updateChild({ questionNumber: event.currentTarget.value })} /></th>
                  <td><TextArea className="simple-rubric-child-title" rows={1} aria-label={`Intitulé de la sous-question ${index + 1}.${childIndex + 1}`}
                    placeholder="Intitulé de la sous-question" value={child.title} maxLength={320} disabled={disabled} readOnly={locked}
                    ref={node => { if (node && addedChildId.current === child.id) { addedChildId.current = null; node.focus(); } }}
                    onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault(); }}
                    onChange={event => updateChild({ title: event.currentTarget.value.replace(/\r?\n/g, ' ') })} /></td>
                  <td>{locked ? <LockedMaximum value={child.maxPoints} /> : <TextInput aria-label={`Points max. sous-question ${index + 1}.${childIndex + 1}`}
                    type="number" min={0} max={10000} step="0.001" value={child.maxPoints} disabled={disabled || locked}
                    onChange={event => {
                      const value = event.currentTarget.value === '' ? 0 : event.currentTarget.valueAsNumber;
                      if (Number.isFinite(value) && value >= 0 && value <= 10000) updateChild({ maxPoints: value });
                    }} />}</td>
                  {!locked && <td><Button variant="quiet" disabled={disabled} aria-label={`Supprimer la sous-question ${childNumber}`}
                    onClick={() => updateChildren(criterion, children.filter(item => item.id !== child.id))}>Supprimer</Button></td>}
                </tr>;
              })}</tbody>
            </table>
            {!locked && addChild(criterion, index)}
          </div>}
        </section>;
      })}
    </div> : rows.length ? <table>
      <thead><tr><th scope="col">N°</th><th scope="col">Intitulé</th><th scope="col">Points max.</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead>
      <tbody>{rows.map((criterion, index) => <tr key={criterion.id} data-dictated={changed.includes(criterion) || undefined}>
        <th scope="row">{numberField(criterion, index)}</th>
        <td>{titleField(criterion, index, virtual)}</td>
        <td>{maximumField(criterion, index)}</td>
        <td>{!locked && <details className="simple-rubric-row-menu"><summary>Actions<span className="visually-hidden"> de la question {index + 1}</span></summary>
          {addChild(criterion, index)}
        </details>}{!locked && !virtual && removeQuestion(criterion, index)}</td>
      </tr>)}</tbody>
    </table> : <p>Aucune question pour l’instant.</p>}
    {!locked && criteria.length > 0 && <div className="simple-rubric-add-tail">
      <Button variant="secondary" disabled={disabled || criteria.length >= 100} onClick={addQuestion}>+ Nouvelle question</Button>
    </div>}
    {criteria.length > 0 && <strong className="rubric-total">{incomplete ? 'Total provisoire' : 'Total'} : {total.toLocaleString('fr-FR')} points</strong>}
    {onOpenNotebook && criteria.length > 0 && !canOpenNotebook && (numberIssues.length ? <div id={numberFeedback} role="status">
      <ul>{numberIssues.map(issue => <li key={issue.id}>
        <strong>{issue.label.trim() || 'Question sans intitulé'}</strong> : {issue.reason === 'duplicate'
          ? `le numéro « ${issue.number} » est utilisé plusieurs fois.`
          : !issue.number.trim() ? 'il manque le numéro.'
          : issue.number === '0' ? 'le numéro 0 n’est pas accepté. Choisissez un numéro libre à partir de 1.'
          : `le numéro « ${issue.number} » n’est pas accepté. Utilisez un format comme 2, 2.1 ou 2a.`}
      </li>)}</ul>
    </div> : <p role="status">Vérifiez les intitulés et les points de chaque question.</p>)}
    {individualBonus && <div inert={dictating}>{individualBonus}</div>}
    {roster && <div inert={dictating}>{roster}</div>}
    {onOpenNotebook && <div className="ds-action-group simple-rubric-notebook">
      <p>Saisie au clavier ou à la voix</p>
      {onResults && <Button variant="outline" disabled={disabled} onClick={onResults}>{onAdjustScale ? 'Résultats du devoir' : 'Résultats et ajustement du barème'}</Button>}
      <Button variant={onCorrectCopies ? 'outline' : 'primary'} disabled={disabled || !canOpenNotebook} onClick={onOpenNotebook}>Saisir les notes</Button>
      {onCorrectCopies && <Button disabled={disabled || !canOpenNotebook} onClick={onCorrectCopies}>Corriger avec l’IA</Button>}
    </div>}
    {append && <Dialog title="Ajouter une question au barème" onClose={() => setAppend(undefined)}
      actions={<><Button variant="secondary" onClick={() => setAppend(undefined)}>Annuler</Button>
        <Button disabled={disabled || !readyToAppend} onClick={confirmAppend}>Ajouter la question</Button></>}>
      <Field label="Intitulé" htmlFor={appendId + '-title'}>
        <TextInput id={appendId + '-title'} autoFocus maxLength={320} value={append.title}
          onChange={event => setAppend({ ...append, title: event.currentTarget.value })} />
      </Field>
      <Field label="Points maximum" htmlFor={appendId + '-points'} hint="Un maximum positif, avec trois décimales au plus.">
        <TextInput id={appendId + '-points'} inputMode="decimal" maxLength={8} value={append.points}
          onChange={event => setAppend({ ...append, points: event.currentTarget.value })} />
      </Field>
      <Field label="Éléments attendus (facultatif)" htmlFor={appendId + '-description'}>
        <TextArea id={appendId + '-description'} rows={3} value={append.description}
          onChange={event => setAppend({ ...append, description: event.currentTarget.value })} />
      </Field>
      <p>Les notes existantes restent en place. La nouvelle question reste sans note jusqu’à la saisie ou à la validation d’une nouvelle correction.</p>
      {appendError && <StatusNotice tone="error">{appendError}</StatusNotice>}
    </Dialog>}
    {confirmClear && <Dialog title="Supprimer toutes les questions ?" onClose={() => setConfirmClear(false)}
      actions={<><Button variant="secondary" autoFocus onClick={() => setConfirmClear(false)}>Annuler</Button>
        <Button variant="danger" disabled={disabled || locked || !criteria.length} onClick={() => {
          onReplace([]); setChanged([]); setEditing(null); setConfirmClear(false);
        }}>Supprimer toutes les questions</Button></>}>
      <p>Les questions et leurs sous-questions seront retirées. Le devoir et ses informations restent inchangés.</p>
    </Dialog>}
    {removing && <Dialog title="Supprimer cette question ?" onClose={() => setRemoveId(null)}
      actions={<><Button variant="secondary" autoFocus onClick={() => setRemoveId(null)}>Annuler</Button>
        <Button variant="danger" disabled={disabled || locked} onClick={() => {
          onRemove(removing.id); setRemoveId(null); setEditing(null);
        }}>Supprimer la question</Button></>}>
      <p>« {removing.title.trim() || 'Question sans intitulé'} » et ses éventuels détails IA seront retirés du barème.</p>
    </Dialog>}
  </section>;
  if (!notebook) return panel;
  return <NotebookFrame context={notebook.context} onReturn={notebook.onReturn} actions={notebook.actions}
    onChangeCategory={disabled ? undefined : notebook.onChangeCategory}>
    <div className="gb-rubric">
      <NotebookTabs active="rubric" onCopies={canOpenNotebook ? onCorrectCopies : undefined} busy={disabled} onEntry={canOpenNotebook ? onOpenNotebook : undefined}
        onStats={onResults} onRubric={() => document.getElementById(title)?.focus()} />
      {notebook.identity}
      {panel}
      {details}
    </div>
  </NotebookFrame>;
}
