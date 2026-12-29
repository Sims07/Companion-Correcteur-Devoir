import { DeepSearch, useDeepSearch } from './DeepSearch.tsx';
import { useState } from 'react';
import { Button, Checkbox, Dialog, StatusNotice, TextInput } from '../../shared/ui/design-system/index.ts';
import { sumGradeScores } from '../../shared/domain/scorePrecision.ts';
import { bonusAllocationStep, addBonus, bonusMaximum, eligible, isBonus, setBonusCap, suggestBonus, undoBonus } from '../domain/notebookBonus.ts';
import { readNotebookResults } from '../domain/voiceNotebookResults.ts';
import type { Notebook } from '../domain/voiceNotebook.ts';
import { ScaleImpact } from './ScaleImpact.tsx';

const fmt = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3, useGrouping: false }).format;

export function BonusEditor({ book, initial, apply, close }: {
  book: Notebook; initial: string; apply: (next: Notebook) => void; close: () => void;
}) {
  const deep = useDeepSearch();
  const [id, select] = useState(initial);
  const [undo, setUndo] = useState(false);
  const [capped, cap] = useState(book.bonus?.capped ?? true);
  const [error, fail] = useState('');
  function proposal(key: string) {
    return Object.fromEntries([...suggestBonus(book,key)].map(([k,v]) => [k,fmt(v)]));
  }
  const [values, edit] = useState(() => proposal(id));
  function choose(key: string, remove = false) {
    deep.clear();
    select(key);
    setUndo(remove);
    edit(proposal(key));
    fail('');
  }
  const source = book.questions.find(q => q.id === id);
  const results = readNotebookResults(book);
  const recipients = eligible(book,id);
  const shares = new Map(recipients.map(q => {
    const value = values[q.id]?.trim().replace(',', '.');
    return [q.id, /^\d+(?:\.\d{1,3})?$/.test(value) ? Number(value) : NaN];
  }));
  let next: Notebook | undefined;
  let warning = '';
  try {
    next = undo ? undoBonus(book) : source ? addBonus(book,id,shares,capped) : setBonusCap(book,capped);
  } catch (e) {
    warning = e instanceof Error ? e.message : 'Vérifiez la répartition.';
  }
  const last = book.bonus?.steps.at(-1);
  return <Dialog size="wide" title="Questions bonus" className="notebook-scale-dialog" onClose={close}
    subtitle="Chaque étudiant garde ses points. Répartissez le maximum de la question sur les autres questions."
    actions={<>
      <Button variant="secondary" onClick={close}>Annuler</Button>
      <Button disabled={deep.running || !next || next === book} onClick={() => {
        if (!next) return;
        try { apply(next); } catch (e) { fail(e instanceof Error ? e.message : 'Enregistrement impossible. Réessayez.'); }
      }}>{undo ? 'Confirmer le retrait' : 'Appliquer les bonus'}</Button>
    </>}>
    <div className="scale-columns">
      <section className="voice-results-scale-editor bonus-editor">
        <h3>Choisir la question</h3>
        <div className="ds-action-group">
          {book.questions.map((q,i) => <Button key={q.id} variant={id === q.id ? 'primary' : 'secondary'}
            disabled={deep.running || !q.maxPoints || isBonus(book,q.id) || !eligible(book,q.id).length}
            aria-pressed={id === q.id} onClick={() => choose(q.id === id ? '' : q.id)}>
            {q.numero ?? i+1} · {q.label} · {fmt(q.maxPoints)} pts{isBonus(book,q.id) && ' bonus'}
          </Button>)}
        </div>
        {last && <Button variant="quiet" disabled={deep.running} onClick={() => choose('',true)}>
          Retirer le dernier bonus · {book.questions.find(q => q.id === last.id)?.label}
        </Button>}
        {undo && <p>Le barème précédant ce bonus sera rétabli, y compris les pondérations modifiées depuis.</p>}
        {source && <>
          <h3>{fmt(source.maxPoints)} pts à répartir · {source.label}</h3>
          <p>{results.completed ? 'La proposition privilégie les deux questions les mieux réussies sur les copies terminées.' :
            'Aucune copie terminée. Partage égal proposé.'} Modifiez les ajouts si besoin.</p>
          <div className="scale-line scale-head"><span>Question</span><span>Après</span><span>Ajout</span></div>
          {recipients.map(q => <div className="scale-line" key={q.id}>
            <span>{q.label} · {fmt(q.maxPoints)} pts</span>
            <span>{Number.isFinite(shares.get(q.id)) ? fmt(q.maxPoints + shares.get(q.id)!) : '—'}</span>
            <TextInput disabled={deep.running} inputMode="decimal" aria-label={'Ajout pour ' + q.label} value={values[q.id]}
              onChange={event => { deep.clear(); edit({ ...values, [q.id]: event.currentTarget.value }); }} />
          </div>)}
          <span aria-live="polite">Répartis · {fmt(sumGradeScores([...shares.values()]))} / {fmt(source.maxPoints)}</span>
          <Button variant="quiet" disabled={deep.running} onClick={() => choose(id)}>Rétablir la proposition</Button>
        </>}
        {!undo && <Checkbox disabled={deep.running} checked={capped} onChange={() => { deep.clear(); cap(!capped); }}>Plafonner la note à {fmt(results.max)} / {fmt(results.max)}</Checkbox>}
        {next && <strong>Barème · {fmt(results.max)} + {fmt(bonusMaximum(next))} pts bonus</strong>}
        {source && results.completed > 0 && next && <>
          {deep.phase === 'ready' && <small>Proposition rapide ou modifiée · Optimalité non vérifiée</small>}
          <DeepSearch search={deep} variables={recipients.length} copies={results.completed}
            units={Math.round(source.maxPoints/bonusAllocationStep(book,id,shares))} fixed step={bonusAllocationStep(book,id,shares)} launch={() => deep.start({ mode:'bonus', book, id, capped, initial:shares }, scenario => {
            edit(Object.fromEntries(book.questions.map((q,i) => [q.id,fmt(scenario.values[i]-q.maxPoints)])));
          })} />
        </>}
        {(warning || error) && <StatusNotice tone="error">{warning || error}</StatusNotice>}
      </section>
      {next && next !== book && <ScaleImpact notebook={book} changes={new Map()} preview={next} />}
    </div>
  </Dialog>;
}
