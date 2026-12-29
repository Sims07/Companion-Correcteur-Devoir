import { DeepSearch, useDeepSearch } from './DeepSearch.tsx';
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import { Button, Checkbox, DesignSystemSelect, StatusNotice, TextInput } from '../../shared/ui/design-system/index.ts';
import { sumGradeScores } from '../../shared/domain/scorePrecision.ts';
import { isBonus } from '../domain/notebookBonus.ts';
import { normalizedResults } from '../domain/scaleImpact.ts';
import type { Scenario } from '../domain/targetAverage.ts';
import type { Notebook } from '../domain/voiceNotebook.ts';

const fmt = new Intl.NumberFormat('fr-FR',{minimumFractionDigits:2,maximumFractionDigits:2}).format;

export function TargetAverage({ notebook, onSelection, onRunning, visible = true }: { onRunning?: (running:boolean) => void; visible?:boolean; notebook:Notebook; onSelection:(values:number[] | null) => void }) {
  const before = normalizedResults(notebook);
  const total = sumGradeScores(notebook.bonus?.steps[0].before ?? notebook.questions.map(q => q.maxPoints));
  const points = (v:number) => v.toLocaleString('fr-FR',{maximumFractionDigits:3});
  const field = useId();
  const [target,setTarget] = useState(() => fmt(before.average < 10.995 ? 11 : Math.min(20,before.average+0.5)));
  const [constraints,setConstraints] = useState({ keepTotal:true, noLoss:true, keepRank:false, step:0.25 });
  const [results,setResults] = useState<Scenario[] | null>(null);
  const [selected,setSelected] = useState(0);
  const [status,setStatus] = useState<'idle'|'busy'|'failed'|'cancelled'>('idle');
  const [seconds,setSeconds] = useState(0);
  const active = useRef<Worker | null>(null);
  const goal = Number(target.replace(',','.'));
  const valid = /^\d{1,2}([.,]\d{1,2})?$/.test(target.trim()) && goal <= 20;
  const deep = useDeepSearch();
  const activeQuestions = notebook.questions.filter(q => q.maxPoints > 0 && !isBonus(notebook,q.id));
  useEffect(() => {
    onRunning?.(deep.running);
    return () => onRunning?.(false);
  },[deep.running,onRunning]);
  const busy = status === 'busy' || deep.running;
  useEffect(() => () => { active.current?.terminate(); active.current = null; },[]);
  useEffect(() => {
    if (status !== 'busy') return;
    const start = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now()-start)/1000)),1000);
    return () => clearInterval(timer);
  },[status]);

  function stop(next:typeof status) {
    active.current?.terminate();
    active.current = null;
    setStatus(next);
  }
  function reset() {
    deep.clear();
    onSelection(null);
    setResults(null);
    setSelected(0);
    setStatus('idle');
  }
  const matched = valid && fmt(goal) === fmt(before.average);
  const conflict = valid && !matched && constraints.noLoss && goal < before.average;
  const ready = valid && !matched && !conflict && before.scores.length > 0;
  const autoSearch = useEffectEvent(() => search());
  useEffect(() => {
    if (!visible || !ready || status !== 'idle' || results !== null) return;
    const timer = setTimeout(autoSearch,350);
    return () => clearTimeout(timer);
  },[visible,ready,status,results,target,constraints]);

  function adjust(delta:number) {
    reset();
    setTarget(fmt(Math.min(20,Math.max(0,(valid ? goal : before.average)+delta))));
  }
  function search() {
    if (active.current || !ready) return;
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
  return <div className="scale-columns target-layout">
    <section className="target-controls">
      <h3>Votre objectif</h3>
      <div className="target-line">Moyenne actuelle <strong>{fmt(before.average)} / 20</strong></div>
      <div className="target-line">
        <label htmlFor={field}>Moyenne souhaitée</label>
        <div className="target-step">
          <Button variant="quiet" aria-label="Diminuer la moyenne de 0,25 point" disabled={busy || (valid && goal === 0)}
            onClick={() => adjust(-0.25)}>−</Button>
          <TextInput id={field} inputMode="decimal" value={target} disabled={busy} aria-invalid={!valid}
            onChange={event => { reset(); setTarget(event.currentTarget.value); }} />
          <Button variant="quiet" aria-label="Augmenter la moyenne de 0,25 point" disabled={busy || (valid && goal === 20)}
            onClick={() => adjust(0.25)}>+</Button>
          <span>/ 20</span>
        </div>
      </div>
      {!valid && <StatusNotice tone="error">Saisissez une moyenne de 0 à 20, avec deux décimales au plus.</StatusNotice>}
      <h4>Contraintes</h4>
      {([['keepTotal','Garder le devoir sur '+points(total)+' points'],
        ['noLoss','Ne diminuer aucune note'],['keepRank','Préserver le classement et les ex æquo']] as const).map(([key,label]) =>
        <Checkbox key={key} checked={constraints[key]} disabled={busy || (key === "keepTotal" && !!notebook.bonus)}
          onChange={() => { reset(); setConstraints({ ...constraints,[key]:!constraints[key] }); }}>{label}
            {key === 'keepTotal' && <small className="target-help">{constraints.keepTotal ?
              'Les points ajoutés à une question sont retirés à une autre.' :
              'Le total peut changer. Les moyennes restent comparées sur 20.'}</small>}
          </Checkbox>)}
      <label className="target-line target-increment">Ajuster les questions par tranches de
        <DesignSystemSelect value={constraints.step} disabled={busy}
          onChange={event => { reset(); setConstraints({...constraints,step:Number(event.currentTarget.value)}); }}>
          {[0.1,0.25,0.5,1].map(step => <option key={step} value={step}>{step.toLocaleString('fr-FR')} pt</option>)}
        </DesignSystemSelect>
      </label>
      <small className="target-help">Exemple · 5 → {points(5+constraints.step)} → {points(5+2*constraints.step)} pts</small>
      {status === 'busy' ? <Button variant="secondary" onClick={() => stop('cancelled')}>Arrêter</Button> :
        (status === 'failed' || status === 'cancelled') && <Button variant="outline" disabled={!ready} onClick={search}>Relancer la recherche</Button>}
    </section>
    <section className="target-controls">
      <h3>{results?.length ? results.length === 1 ? '1 scénario possible' : results.length+' scénarios possibles' : 'Scénarios'}</h3>
      {matched && <StatusNotice tone="info">La moyenne souhaitée est déjà atteinte au centième.</StatusNotice>}
      {conflict && <StatusNotice tone="warning">Pour viser moins de {fmt(before.average)} / 20, décochez « Ne diminuer aucune note » ou augmentez la moyenne souhaitée.</StatusNotice>}
      {status === 'busy' && <p role="status">Comparaison des barèmes · {seconds} s</p>}
      {status === 'failed' && <StatusNotice tone="error">Échec du calcul local. Relancez la recherche.</StatusNotice>}
      {status === 'cancelled' && <StatusNotice tone="info">Recherche arrêtée. Aucune note modifiée.</StatusNotice>}
      {!results && status === 'idle' && ready && <p role="status">Recherche automatique des ajustements…</p>}
      {results && ready && <>
        {deep.phase === 'ready' && <small>Recherche rapide · Optimalité non vérifiée</small>}
        <DeepSearch search={deep} target={goal} variables={activeQuestions.length} copies={before.scores.length}
          units={activeQuestions.reduce((sum,q) => sum + Math.floor((Math.round(q.maxPoints*1000)-1)/Math.round(constraints.step*1000)),0)}
          fixed={constraints.keepTotal || !!notebook.bonus} step={constraints.step} launch={() => {
          deep.start({ mode:'average', book:notebook, options:{ ...constraints,target:goal } }, scenario => {
            setResults(scenario.count ? [scenario] : []);
            setSelected(0);
            onSelection(scenario.count ? scenario.values : null);
          });
        }} />
        {deep.phase !== 'ready' && <Button variant="quiet" disabled={deep.running} onClick={search}>Revenir à la recherche rapide</Button>}
      </>}
      {results && !results.length && deep.phase !== 'done' && !deep.running && <StatusNotice tone="warning">Aucune amélioration trouvée parmi les barèmes testés. Essayez un autre nombre de points ou modifiez les contraintes.</StatusNotice>}
      {results && results.length > 0 && <>
        {fmt(results[0].average) === fmt(goal) ? <p className="visually-hidden" role="status">Objectif atteint au centième.</p> :
          <p role="status">Objectif de {fmt(goal)} / 20 non atteint. Meilleure moyenne trouvée avec ces contraintes · {fmt(results[0].average)} / 20 (écart de {fmt(Math.abs(goal-results[0].average))} pt).</p>}
        {results.map((scenario,i) => <label key={i} className="target-card" data-selected={selected === i}>
          <input type="radio" disabled={deep.running} name={field+'-scenario'} checked={selected === i}
            onChange={() => { setSelected(i); onSelection(scenario.values); }} />
          <span className="target-choice">
            <span className="target-line"><strong>{i+1}. Modifier {scenario.count === 1 ? 'une question' : scenario.count+' questions'}</strong>
              <strong>{fmt(scenario.average)} / 20</strong></span>
            {selected === i && notebook.questions.map((q,j) => q.maxPoints !== scenario.values[j] &&
              <span key={q.id}>{q.label} · {q.maxPoints.toLocaleString('fr-FR')} → {scenario.values[j].toLocaleString('fr-FR')} pts</span>)}
            {!constraints.keepTotal && <span>Barème sur {points(sumGradeScores(scenario.values))} points</span>}
            <strong className={scenario.losses ? 'scale-warning' : 'target-gain'}>
              {scenario.losses ? scenario.losses+(scenario.losses === 1 ? ' note en baisse' : ' notes en baisse') : 'Aucune baisse'} · Gain maximal +{fmt(scenario.gain)} pt
            </strong>
          </span>
        </label>)}
      </>}
    </section>
  </div>;
}
