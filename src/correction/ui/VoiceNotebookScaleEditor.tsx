import { useId, useRef, useState, type FormEvent } from 'react';
import { Button, Field, StatusNotice, TextInput } from '../../shared/ui/design-system/index.ts';
import { sumGradeScores } from '../../shared/domain/scorePrecision.ts';
import type { NotebookQuestion } from '../domain/voiceNotebook.ts';

const number = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });

function readMaximum(text: string) {
  const clean = text.trim().replace(',', '.');
  return /^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(clean) ? Number(clean) : NaN;
}

export function VoiceNotebookScaleEditor({ questions, onApply }: {
  questions: readonly NotebookQuestion[];
  onApply: (maximums: ReadonlyMap<string, number>) => void;
}) {
  const ids = useId();
  const opener = useRef<HTMLButtonElement>(null);
  const [values, setValues] = useState<string[] | null>(null);
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const maximums = values?.map((value, i) => value === String(questions[i].maxPoints).replace('.', ',')
    ? questions[i].maxPoints : readMaximum(value)) ?? [];
  const originalTotal = sumGradeScores(questions.map(q => q.maxPoints));
  const valid = maximums.every((maximum, i) => Number.isFinite(maximum) && maximum <= 10000 &&
    (maximum > 0 || maximum === questions[i].maxPoints));
  const change = maximums.flatMap((maximum, i): [string, number][] =>
    maximum === questions[i].maxPoints ? [] : [[questions[i].id, maximum]]);

  function close() {
    setValues(null);
    opener.current?.focus();
  }

  function apply(event: FormEvent) {
    event.preventDefault();
    if (!valid) {
      setMessage({ tone: 'error', text: 'Indiquez un maximum positif par question, avec deux décimales au plus.' });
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

  return <section className="voice-notebook-panel" aria-labelledby={ids + '-title'}>
    <div className="voice-notebook-section-heading">
      <h3 id={ids + '-title'}>Barème du devoir</h3>
      <Button ref={opener} variant="outline" aria-expanded={values !== null} aria-controls={values ? ids + '-form' : undefined}
        onClick={() => {
          setMessage(null);
          if (values) close();
          else setValues(questions.map(q => String(q.maxPoints).replace('.', ',')));
        }}>Ajuster le barème</Button>
    </div>
    {values ? <form id={ids + '-form'} className="voice-results-scale-editor" onSubmit={apply}>
      <p>Les points saisis seront recalculés au prorata sur toutes les copies de ce devoir. Les cases vides resteront vides.</p>
      <div className="voice-notebook-input-grid">
        {questions.map((question, i) => <Field key={question.id}
          label={`${i + 1}. ${question.label} : maximum`} htmlFor={ids + '-' + i}>
          <TextInput id={ids + '-' + i} inputMode="decimal" value={values[i]} onChange={event => {
            const value = event.currentTarget.value;
            setValues(values.map((current, position) => position === i ? value : current));
            setMessage(null);
          }} />
        </Field>)}
      </div>
      {valid && change.length > 0 && <p>Barème total : {number.format(originalTotal)} → {number.format(sumGradeScores(maximums))} points.</p>}
      <div className="ds-action-group">
        <Button type="submit" variant="primary" disabled={!change.length}>Appliquer et recalculer</Button>
        <Button variant="secondary" onClick={() => { setMessage(null); close(); }}>Annuler</Button>
      </div>
    </form> : <p>Total : {number.format(originalTotal)} points.</p>}
    {message && <StatusNotice tone={message.tone}>{message.text}</StatusNotice>}
  </section>;
}
