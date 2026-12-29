import type { ScalePdfPort } from '../ports/scaleJustification.ts';
import { ScaleJustificationExport } from './ScaleJustificationExport.tsx';
import { isBonus, bonusMaximum } from '../domain/notebookBonus.ts';
import { BonusEditor } from './BonusEditor.tsx';
import { TargetAverage } from './TargetAverage.tsx';
import { ScaleImpact } from './ScaleImpact.tsx';
import { useId, useRef, useState, type ReactNode, type FormEvent } from 'react';
import { Button, Dialog, StatusNotice, TextInput } from '../../shared/ui/design-system/index.ts';
import { sumGradeScores } from '../../shared/domain/scorePrecision.ts';
import type { Notebook } from '../domain/voiceNotebook.ts';

const number = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 });

function readMaximum(text: string) {
  const clean = text.trim().replace(',', '.');
  return /^(?:\d+(?:\.\d{1,3})?|\.\d{1,3})$/.test(clean) ? Number(clean) : NaN;
}

export function VoiceNotebookScaleEditor({ notebook, onApply, renderLauncher, initiallyOpen, title, scalePdf }: {
  initiallyOpen?: boolean;
  title?: string;
  scalePdf?: ScalePdfPort;
  renderLauncher?: (simulate:(values:number[]) => void, bonus:(id:string) => void) => ReactNode;
  notebook: Notebook;
  onApply: (maximums: ReadonlyMap<string, number>, preview?: Notebook) => void;
}) {
  const [bonus, openBonus] = useState<string | null>(null);
  const { questions } = notebook;
  const [running,setRunning] = useState(false);
  const [assisted, setAssisted] = useState(false);
  const ids = useId();
  const [selection,setSelection] = useState<number[] | null>(null);
  const manual = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const [values, setValues] = useState<string[] | null>(() => initiallyOpen ? questions.map(q => String(q.maxPoints).replace('.', ',')) : null);
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const maximums = values?.map((value, i) => value === String(questions[i].maxPoints).replace('.', ',')
    ? questions[i].maxPoints : readMaximum(value)) ?? [];
  const originalTotal = sumGradeScores(questions.map(q => q.maxPoints));
  const balanced = sumGradeScores(maximums) === originalTotal;
  const valid = (!notebook.bonus || (balanced && questions.every((q,i) => !isBonus(notebook,q.id) || maximums[i] === q.maxPoints))) && maximums.every((maximum, i) => Number.isFinite(maximum) && maximum <= 10000 &&
    (maximum > 0 || (balanced && maximum === 0) || maximum === questions[i].maxPoints));
  const change = maximums.flatMap((maximum, i): [string, number][] =>
    maximum === questions[i].maxPoints ? [] : [[questions[i].id, maximum]]);

  function close() {
    setAssisted(false);
    setSelection(null);
    setValues(null);
    opener.current?.focus();
  }

  function apply(event: FormEvent) {
    event.preventDefault();
    if (!valid) {
      setMessage({ tone: 'error', text: 'Indiquez un maximum positif par question, avec trois décimales au plus.' });
      return;
    }
    if (!change.length) return;
    try {
      onApply(new Map(change));
      setMessage({ tone: 'success', text: 'Barème ajusté. Les points déjà saisis ont été recalculés.' });
      close();
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : 'Le barème n’a pas été modifié.' });
    }
  }

  return <>
    <Button ref={opener} className="voice-results-scale-toggle" variant="quiet" aria-expanded={values !== null}
      aria-controls={values ? ids + '-form' : undefined} onClick={() => {
        setMessage(null);
        if (values) close();
        else setValues(questions.map(q => String(q.maxPoints).replace('.', ',')));
      }}>Ajuster le barème</Button>
    {scalePdf && <ScaleJustificationExport notebook={notebook} title={title ?? "Devoir"} exportPdf={scalePdf} />}
    {renderLauncher?.(next => {
      setValues(next.map(value => String(value).replace('.', ',')));
      setMessage(null);
    },openBonus)}
    {bonus !== null && <BonusEditor key={notebook.revision} book={notebook} initial={bonus}
      close={() => openBonus(null)} apply={next => {
        onApply(new Map(),next);
        openBonus(null);
        setMessage({ tone:'success', text:'Barème et notes mis à jour.' });
      }} />}
    {values && <Dialog title="Ajuster le barème" size="wide" className="notebook-scale-dialog"
      subtitle={assisted ? "Simulez un ajustement du barème pour atteindre une moyenne cible." : "Modifiez les points par question pour voir les effets sur les notes avant de valider."}
      onClose={() => { setMessage(null); close(); }}
      actions={assisted ? <>
        <span className="target-note">Aucune note modifiée.</span>
        <Button variant="quiet" onClick={close}>Annuler</Button>
        <Button key="preview" disabled={!selection || running} onClick={event => {
          event.preventDefault();
          if (!selection) return;
          setValues(selection.map(value => String(value).replace('.', ',')));
          setMessage(null);
          setAssisted(false);
          requestAnimationFrame(() => {
            manual.current?.focus();
            manual.current?.scrollIntoView({ block:'nearest' });
          });
        }}>Prévisualiser les impacts</Button>
      </> : <>
        <Button variant="quiet" onClick={() => {
          setValues(questions.map(q => String(q.maxPoints).replace('.', ',')));
          setMessage(null);
        }}>Réinitialiser</Button>
        <Button variant="secondary" onClick={() => { setMessage(null); close(); }}>Annuler</Button>
        <Button key="apply" type="submit" form={ids + '-form'} disabled={!valid || !change.length}>Appliquer et recalculer</Button>
      </>}>
      <div className="ds-action-group scale-modes">
        <Button ref={manual} variant="quiet" aria-pressed={!assisted} onClick={() => setAssisted(false)}>Manuel</Button>
        <Button variant="quiet" aria-pressed={assisted} onClick={() => setAssisted(true)}>Objectif de moyenne{running && !assisted && ' · Calcul en cours'}</Button>
        {questions.length > 1 && <Button variant="quiet" onClick={() => { close(); openBonus(''); }}>Questions bonus</Button>}
      </div>
      {notebook.bonus && <p>Les {number.format(bonusMaximum(notebook))} points bonus sont conservés. Le total hors bonus reste fixe.</p>}
      <div hidden={!assisted}>
        <TargetAverage visible={assisted} key={notebook.revision} notebook={notebook} onSelection={setSelection} onRunning={setRunning} />
      </div>
      {!assisted && <div className="scale-columns">
      <form id={ids + '-form'} className="voice-results-scale-editor" onSubmit={apply}>
        <div className="scale-line scale-head" aria-hidden="true"><span>Question</span><span>Actuel</span><span>Nouveau</span></div>
        {questions.map((question, i) => <div key={question.id} className="scale-line" data-changed={maximums[i] !== question.maxPoints}>
          <label htmlFor={ids + '-' + i}>{question.numero ?? i + 1} · {question.label}<span className="visually-hidden"> : maximum</span></label>
          <span>{number.format(question.maxPoints)}</span>
          <TextInput disabled={isBonus(notebook,question.id)} id={ids + '-' + i} inputMode="decimal" value={values[i]}
            aria-invalid={!Number.isFinite(maximums[i]) || maximums[i] > 10000 || (!balanced && maximums[i] <= 0 && maximums[i] !== question.maxPoints)}
            onChange={event => {
              const value = event.currentTarget.value;
              setValues(values.map((current, position) => position === i ? value : current));
              setMessage(null);
            }} />
        </div>)}
        {maximums.some((v,i) => v === 0 && questions[i].maxPoints > 0) &&
          <p>Une question à 0 point ne compte plus dans la note. Le total du barème doit rester identique.</p>}
        {!valid ? <StatusNotice tone="error">{notebook.bonus ? 'Conservez le total hors bonus.' : 'Saisissez un maximum positif jusqu’à 10 000, avec trois décimales au plus.'}</StatusNotice> :
          <strong className="scale-total" aria-live="polite">Barème {notebook.bonus ? "bonus inclus" : "total"} : {number.format(originalTotal)}{change.length > 0 && ` → ${number.format(sumGradeScores(maximums))}`} points.</strong>}
        {message && <StatusNotice tone={message.tone}>{message.text}</StatusNotice>}
      </form>
      {valid && <ScaleImpact notebook={notebook} changes={new Map(change)} />}
      </div>}
    </Dialog>}
    {!values && message && <div className="voice-results-scale-message"><StatusNotice tone={message.tone}>{message.text}</StatusNotice></div>}
  </>;
}
