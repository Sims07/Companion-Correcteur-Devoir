import { useEffect, useRef, useState } from 'react';
import { Button, Checkbox, DesignSystemSelect, StatusNotice, TextInput } from '../../shared/ui/design-system/index.ts';
import { normalizedResults } from '../domain/scaleImpact.ts';
import type { Scenario } from '../domain/targetAverage.ts';
import type { Notebook } from '../domain/voiceNotebook.ts';

const fmt = new Intl.NumberFormat('fr-FR',{minimumFractionDigits:2,maximumFractionDigits:2}).format;

export function TargetAverage({ notebook, onSelection }: { notebook:Notebook; onSelection:(values:number[] | null) => void }) {
  const before = normalizedResults(notebook);
  const [target,setTarget] = useState('11');
  const [constraints,setConstraints] = useState({ keepTotal:true, noLoss:true, keepRank:false, step:0.25 });
  const [results,setResults] = useState<Scenario[] | null>(null);
  const [selected,setSelected] = useState(0);
  const [status,setStatus] = useState<'idle'|'busy'|'failed'|'cancelled'>('idle');
  const [seconds,setSeconds] = useState(0);
  const active = useRef<Worker | null>(null);
  const goal = Number(target.replace(',','.'));
  const valid = /^\d{1,2}([.,]\d{1,2})?$/.test(target.trim()) && goal <= 20;
  const busy = status === 'busy';
  useEffect(() => () => { active.current?.terminate(); active.current = null; },[]);
  useEffect(() => {
    if (!busy) return;
    const start = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now()-start)/1000)),1000);
    return () => clearInterval(timer);
  },[busy]);

  function stop(next:typeof status) {
    active.current?.terminate();
    active.current = null;
    setStatus(next);
  }
  function reset() {
    onSelection(null);
    setResults(null);
    setSelected(0);
    setStatus('idle');
  }
  function search() {
    if (active.current || !valid) return;
    reset();
    setSeconds(0);
    setStatus('busy');
    try {
      const worker = new Worker(new URL('./targetAverageWorker.ts',import.meta.url),{ type:'module' });
      active.current = worker;
      worker.onmessage = ({ data }:MessageEvent<Scenario[]>) => {
        if (worker !== active.current) return;
        stop('idle');
        onSelection(data[0]?.values ?? null);
        setResults(data);
      };
      worker.onerror = worker.onmessageerror = () => {
        if (worker === active.current) stop('failed');
      };
      worker.postMessage({ notebook, options:{ ...constraints,target:goal } });
    } catch { stop('failed'); }
  }

  if (!before.scores.length) return <p>Terminez une copie avec un barème positif pour rechercher un ajustement.</p>;
  const matched = valid && fmt(goal) === fmt(before.average);
  return <div className="scale-columns">
    <section className="target-controls">
      <h3>Votre objectif</h3>
      <div>Moyenne actuelle · <strong>{fmt(before.average)} / 20</strong></div>
      <label>Moyenne souhaitée sur 20
        <TextInput inputMode="decimal" value={target} disabled={busy} aria-invalid={!valid}
          onChange={event => { reset(); setTarget(event.currentTarget.value); }} />
      </label>
      {!valid && <StatusNotice tone="error">Saisissez une moyenne de 0 à 20, avec deux décimales au plus.</StatusNotice>}
      <h4>Contraintes</h4>
      {([['keepTotal','Conserver le total du barème'],['noLoss','Ne diminuer aucune note'],
        ['keepRank','Préserver le classement et les ex æquo']] as const).map(([key,label]) =>
        <Checkbox key={key} checked={constraints[key]} disabled={busy}
          onChange={() => { reset(); setConstraints({ ...constraints,[key]:!constraints[key] }); }}>{label}</Checkbox>)}
      <label>Pas de modification
        <DesignSystemSelect value={constraints.step} disabled={busy}
          onChange={event => { reset(); setConstraints({...constraints,step:Number(event.currentTarget.value)}); }}>
          {[0.1,0.25,0.5,1].map(step => <option key={step} value={step}>{step.toLocaleString('fr-FR')} pt</option>)}
        </DesignSystemSelect>
      </label>
      <Button disabled={busy || !valid || matched} onClick={search}>{busy ? 'Recherche en cours…' : 'Rechercher'}</Button>
      {busy && <Button variant="secondary" onClick={() => stop('cancelled')}>Arrêter</Button>}
    </section>
    <section className="target-controls">
      <h3>Scénarios</h3>
      {matched && <StatusNotice tone="info">La moyenne souhaitée est déjà atteinte au centième.</StatusNotice>}
      {busy && <p role="status">Comparaison des barèmes · {seconds} s</p>}
      {status === 'failed' && <StatusNotice tone="error">Échec du calcul local. Relancez la recherche.</StatusNotice>}
      {status === 'cancelled' && <StatusNotice tone="info">Recherche arrêtée. Aucune note modifiée.</StatusNotice>}
      {!results && status === 'idle' && !matched && <p>Recherchez des ajustements puis vérifiez leurs effets sur les copies terminées.</p>}
      {results && !results.length && <StatusNotice tone="warning">
        {constraints.noLoss && goal < before.average ? 'Une moyenne plus basse exige de diminuer au moins une note.' :
          'Aucune amélioration trouvée parmi les barèmes testés. Essayez un autre pas ou modifiez les contraintes.'}
      </StatusNotice>}
      {results && results.length > 0 && <>
        <p role="status">{fmt(results[0].average) === fmt(goal) ? 'Objectif atteint au centième.' :
          'Objectif non atteint. Voici les options les plus proches trouvées.'}</p>
        {results.map((scenario,i) => <Button key={i} variant="row" aria-pressed={selected === i}
          onClick={() => { setSelected(i); onSelection(scenario.values); }}>
          <span className="target-choice">
            <strong>{selected === i && '✓ '}Scénario {i+1} · {fmt(scenario.average)} / 20</strong>
            {notebook.questions.map((q,j) => q.maxPoints !== scenario.values[j] &&
              <span key={q.id}>{q.label} · {fmt(q.maxPoints)} → {fmt(scenario.values[j])} pts</span>)}
            <span>{scenario.losses ? scenario.losses+' en baisse' : 'Aucune baisse'} · Gain maximal {fmt(scenario.gain)} / 20</span>
          </span>
        </Button>)}

      </>}
      <small>Recherche locale limitée à deux transferts de points. Aucune note modifiée.</small>
    </section>
  </div>;
}
