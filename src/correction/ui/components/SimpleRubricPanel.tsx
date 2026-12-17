import { Fragment, useId, useRef, useState, type ReactNode } from 'react';
import { Button, Dialog, TextInput } from '../../../shared/ui/design-system/index.ts';
import { sumGradeScores } from '../../../shared/domain/scorePrecision.ts';
import type { RubricCriterion, RubricSubcriterion } from '../../domain/rubric.ts';
import { notebookQuestions } from '../../domain/notebookRoster.ts';
import { validQuestionNumbers } from '../../domain/voiceNotebook.ts';
import { NotebookFrame, NotebookTabs } from '../NotebookTabs.tsx';
import type { AssessmentType, locationOf } from '../../domain/gradebook.ts';
import { RubricDictation, type RubricVoice } from './RubricDictation.tsx';
import './SimpleRubricPanel.css';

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
  onResults?: () => void;
  onAdjustScale?: () => void;
  details?: ReactNode;
  onOpenNotebook?: () => void;
};

export function SimpleRubricPanel({ notebook, dictation, roster, onResults, onAdjustScale, details, criteria, importer, disabled: externalBusy, locked, canOpenNotebook, onReplace, onEdit: editExisting, onRemove, onOpenNotebook }: Props) {
  const title = useId();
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
  const addedIndex = useRef<number | null>(null);
  const [removeId, setRemoveId] = useState<string | null>(null);
  const removing = criteria.find(({ id }) => id === removeId);
  const incomplete = criteria.some(q => q.pointsPending);
  const total = sumGradeScores(criteria.map(({ maxPoints }) => maxPoints));
  const panel = <section className="panel simple-rubric" aria-label="Questions et points">
    <h2 id={title} tabIndex={-1}>Barème</h2>
    {locked ? <div className="ds-action-group">
      <p>Des notes sont déjà saisies. Les questions sont verrouillées pour conserver les notes existantes.{!onAdjustScale && ' Pour modifier les points, utilisez « Ajuster le barème » dans les résultats détaillés.'}</p>
      {onAdjustScale && <Button variant="outline" disabled={disabled} onClick={onAdjustScale}>Ajuster le barème</Button>}
    </div> : <>
      <div className="ds-action-group simple-rubric-tools">
        <Button variant="secondary" disabled={disabled || criteria.length >= 100} onClick={() => {
          addedIndex.current = rows.length;
          onReplace([...rows, blankQuestion()]);
          if (virtual) setDraft(blankQuestion());
        }}>+ Ajouter une question</Button>
      </div>
      <div className="ds-action-group simple-rubric-dictation">
        <RubricDictation config={dictation} criteria={criteria} disabled={externalBusy || !!removeId}
          onBusy={setDictating} onReplace={next => {
            setChanged(next.filter((row, i) => row !== criteria[i]));
            onReplace(next);
          }} />
      </div>
      {!dictating && importer}
    </>}
    {rows.length ? <table>
      <thead><tr><th scope="col">N°</th><th scope="col">Intitulé</th><th scope="col">Points max.</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead>
      <tbody>{rows.map((criterion, index) => <Fragment key={criterion.id}><tr data-dictated={changed.includes(criterion) || undefined}>
        <th scope="row"><TextInput aria-label={`Numéro de la question ${index + 1}`} maxLength={15}
          value={criterion.questionNumber ?? (criterion.subcriteria?.length && criterion.subcriteria.every(child => child.questionNumber) ? '' : String(index + 1))}
          placeholder={criterion.subcriteria?.length ? '—' : undefined} disabled={disabled || locked}
          onChange={event => onEdit(criterion.id, { questionNumber: event.currentTarget.value })} /></th>
        <td><TextInput aria-label={`Intitulé de la question ${index + 1}`} data-empty-rubric={virtual ? '' : undefined}
          aria-invalid={changed.includes(criterion) && !criterion.title.trim()} autoFocus={virtual} value={criterion.title}
          disabled={disabled || locked} maxLength={320} placeholder="Intitulé de la question"
          ref={node => {
            if (node && addedIndex.current === index) { addedIndex.current = null; node.focus(); }
          }}
          onChange={event => onEdit(criterion.id, { title: event.currentTarget.value })} /></td>
        <td><TextInput aria-label={`Points max. question ${index + 1}`} type="number" min={0} max={10000} step="0.01"
          disabled={disabled || locked || Boolean(criterion.subcriteria?.length)} aria-invalid={criterion.pointsPending} value={!criterion.pointsPending && Number.isFinite(criterion.maxPoints) ? criterion.maxPoints : ''}
          onChange={event => onEdit(criterion.id, { maxPoints: event.currentTarget.value === '' ? 0 : event.currentTarget.valueAsNumber })} /></td>
        <td><div className="ds-action-group simple-rubric-row-actions">
          <Button variant="quiet" disabled={disabled || locked || (criterion.subcriteria?.length ?? 0) >= 100}
            title="Ajouter une sous-question" aria-label={`Ajouter une sous-question à la question ${index + 1}`}
            onClick={() => updateChildren(criterion, [...criterion.subcriteria ?? [], {
              id: `subcriterion-${crypto.randomUUID()}`, title: '', description: '',
              maxPoints: criterion.subcriteria?.length ? 0 : criterion.maxPoints,
            }])}>+</Button>
          {!virtual && <Button variant="quiet" disabled={disabled || locked} aria-label={`Supprimer la question ${index + 1}`}
          onClick={() => setRemoveId(criterion.id)}>×</Button>}</div></td>
      </tr>
      {(criterion.subcriteria ?? []).map((child, childIndex, children) => {
        const parentNumber = criterion.questionNumber ?? String(index + 1);
        const childNumber = child.questionNumber ?? `${parentNumber}.${childIndex + 1}`;
        const updateChild = (patch: Partial<RubricSubcriterion>) => updateChildren(criterion,
          children.map(item => item.id === child.id ? { ...item, ...patch } : item));
        return <tr className="simple-rubric-subquestion" key={child.id}>
          <th scope="row"><TextInput aria-label={`Numéro de la sous-question ${index + 1}.${childIndex + 1}`}
            value={childNumber} maxLength={15} disabled={disabled || locked}
            onChange={event => updateChild({ questionNumber: event.currentTarget.value })} /></th>
          <td><TextInput aria-label={`Intitulé de la sous-question ${index + 1}.${childIndex + 1}`}
            placeholder="Intitulé de la sous-question" value={child.title} maxLength={320} disabled={disabled || locked}
            onChange={event => updateChild({ title: event.currentTarget.value })} /></td>
          <td><TextInput aria-label={`Points max. sous-question ${index + 1}.${childIndex + 1}`}
            type="number" min={0} max={10000} step="0.01" value={child.maxPoints} disabled={disabled || locked}
            onChange={event => {
              const value = event.currentTarget.value === '' ? 0 : event.currentTarget.valueAsNumber;
              if (Number.isFinite(value) && value >= 0 && value <= 10000) updateChild({ maxPoints: value });
            }} /></td>
          <td><Button variant="quiet" disabled={disabled || locked}
            aria-label={`Supprimer la sous-question ${childNumber}`}
            onClick={() => updateChildren(criterion, children.filter(item => item.id !== child.id))}>×</Button></td>
        </tr>;
      })}
      </Fragment>)}</tbody>
    </table> : <p>Aucune question pour l’instant.</p>}
    {criteria.length > 0 && <strong className="rubric-total">{incomplete ? 'Total provisoire' : 'Total'} : {total.toLocaleString('fr-FR')} points</strong>}
    {onOpenNotebook && criteria.length > 0 && !canOpenNotebook && <p role="status">
      {validQuestionNumbers(notebookQuestions(criteria)) ? 'Vérifiez les intitulés et les points de chaque question.' :
        'Utilisez des numéros distincts, par exemple 1.1, 1.2 et 2.'}
    </p>}
    {roster && <div inert={dictating}>{roster}</div>}
    {onOpenNotebook && <div className="ds-action-group simple-rubric-notebook">
      <p>Saisie au clavier ou à la voix</p>
      {onResults && <Button variant="outline" disabled={disabled} onClick={onResults}>{onAdjustScale ? 'Résultats du devoir' : 'Résultats et ajustement du barème'}</Button>}
      <Button disabled={disabled || !canOpenNotebook} onClick={onOpenNotebook}>Saisir les notes</Button>
    </div>}
    {removing && <Dialog title="Supprimer cette question ?" onClose={() => setRemoveId(null)}
      actions={<><Button variant="secondary" autoFocus onClick={() => setRemoveId(null)}>Annuler</Button>
        <Button variant="danger" disabled={disabled || locked} onClick={() => {
          onRemove(removing.id); setRemoveId(null);
        }}>Supprimer la question</Button></>}>
      <p>« {removing.title.trim() || 'Question sans intitulé'} » et ses éventuels détails IA seront retirés du barème.</p>
    </Dialog>}
  </section>;
  if (!notebook) return panel;
  return <NotebookFrame context={notebook.context} onReturn={notebook.onReturn} actions={notebook.actions}
    onChangeCategory={disabled ? undefined : notebook.onChangeCategory}>
    <div className="gb-rubric">
      <NotebookTabs active="rubric" busy={disabled} onEntry={canOpenNotebook ? onOpenNotebook : undefined}
        onStats={onResults} onRubric={() => document.getElementById(title)?.focus()} />
      {notebook.identity}
      {panel}
      {details}
    </div>
  </NotebookFrame>;
}
