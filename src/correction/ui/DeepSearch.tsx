import { useEffect, useRef, useState } from 'react';
import { Button, DesignSystemSelect, StatusNotice } from '../../shared/ui/design-system/index.ts';
import type { SearchRequest, SearchUpdate } from '../domain/scaleSearch.ts';
import type { Scenario } from '../domain/targetAverage.ts';

type Phase = 'ready' | 'running' | 'stopped' | 'timed-out' | 'done' | 'failed';

// Rough workload indicator, not a prediction of the number of branches pruned.
export function searchDifficulty(variables: number, copies: number, units: number, fixed: boolean) {
  // Stars and bars: C(units + variables - 1, variables - 1), ignoring upper bounds.
  const terms = Math.min(Math.max(0, variables - 1), units);
  let log = 0;
  for (let i=1; i<=terms; i++) log += Math.log10((units + variables - 1 - terms + i)/i);
  const cost = log + Math.log10(Math.max(1,copies));
  if (!fixed || cost >= 9) return 'high';
  if (cost >= 6) return 'moderate';
  return 'low';
}

export function useDeepSearch() {
  const worker = useRef<Worker | null>(null);
  const [phase,setPhase] = useState<Phase>('ready');
  const [seconds,setSeconds] = useState(0);
  const [best,setBest] = useState<Scenario>();
  const [limit,setLimit] = useState(30);
  const deadline = useRef<ReturnType<typeof setTimeout> | null>(null);
  const running = phase === 'running';

  function finish(state: Phase) {
    if (deadline.current !== null) clearTimeout(deadline.current);
    deadline.current = null;
    worker.current?.terminate();
    worker.current = null;
    setPhase(state);
  }
  useEffect(() => () => {
    worker.current?.terminate(); worker.current = null;
    if (deadline.current !== null) clearTimeout(deadline.current);
    deadline.current = null;
  },[]);
  useEffect(() => {
    if (!running) return;
    const start = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now()-start)/1000)),1000);
    return () => clearInterval(timer);
  },[running]);

  function start(request: SearchRequest, receive: (result: Scenario) => void) {
    if (worker.current) return;
    setSeconds(0);
    setPhase('running');
    try {
      const job = new Worker(new URL('./scaleSearchWorker.ts',import.meta.url),{ type:'module' });
      worker.current = job;
      job.onmessage = ({ data }: MessageEvent<SearchUpdate>) => {
        if (worker.current !== job) return;
        if (data.best && (data.best.count || data.done)) {
          setBest(data.best);
          receive(data.best);
        }
        if (data.done) finish(data.best ? 'done' : 'failed');
      };
      job.onerror = job.onmessageerror = () => {
        if (worker.current === job) finish('failed');
      };
      if (limit > 0) deadline.current = setTimeout(() => {
        if (worker.current === job) finish('timed-out');
      },limit*1000);
      job.postMessage(request);
    } catch { finish('failed'); }
  }

  return { running, phase, seconds, best, limit, setLimit, start, stop: () => finish('stopped'),
    clear: () => { finish('ready'); setBest(undefined); } };
}

export function DeepSearch({ search, launch, target, variables, copies, units, fixed, step }: {
  search: ReturnType<typeof useDeepSearch>; launch: () => void; target?: number;
  variables: number; copies: number; units: number; fixed: boolean; step: number;
}) {
  const { phase, seconds, best, limit } = search;
  const difficulty = searchDifficulty(variables,copies,units,fixed);
  return <section className="target-controls">
    <h4>Recherche approfondie</h4>
    <small className="target-help">{target === undefined ?
      'Maximiser la moyenne finale avec le plafond choisi, par centième de point.' :
      'Approcher la moyenne souhaitée au plus près. À égalité, limiter les baisses, puis les changements de barème et le gain maximal.'}
      </small>
    <small className="target-help">{variables} questions à ajuster · {copies} copies terminées · Pas de {step.toLocaleString('fr-FR')} pt</small>
    <StatusNotice tone={difficulty === 'high' ? 'warning' : 'info'}>
      Recherche rapide recommandée. {difficulty === 'high' ? 'Coût potentiellement très élevé : plusieurs minutes ou davantage.' : difficulty === 'moderate' ? 'Calcul potentiellement long : secondes à minutes.' : 'Petit espace de recherche : résultat souvent rapide.'} Durée indicative, non garantie.
    </StatusNotice>
    {phase === 'running' ? <>
      <p role="status">Vérification de l’optimalité · {seconds} s{limit > 0 && ` / ${limit} s`}</p>
      <Button variant="secondary" onClick={search.stop}>Arrêter et conserver la proposition</Button>
    </> : phase === 'done' && best ? <StatusNotice tone="success">
      {target !== undefined && Math.abs(best.average-target)>1e-10 ?
        'Cible exacte inaccessible avec ces contraintes. ' : ''}
      {best.count ? 'Solution optimale démontrée.' : 'Le barème actuel est optimal.'}
    </StatusNotice> : <>
      {phase === 'failed' && <StatusNotice tone="error">Calcul interrompu. La proposition disponible est conservée.</StatusNotice>}
      {phase === 'stopped' && <StatusNotice tone="info">Recherche arrêtée. Optimalité non démontrée.</StatusNotice>}
      {phase === 'timed-out' && <StatusNotice tone="info">Temps maximal atteint. Proposition disponible conservée. Optimalité non démontrée.</StatusNotice>}
      <label className="target-line">Temps maximal de recherche
        <DesignSystemSelect value={limit} onChange={event => search.setLimit(Number(event.currentTarget.value))}>
          <option value={10}>10 secondes</option>
          <option value={30}>30 secondes (recommandé)</option>
          <option value={120}>2 minutes</option>
          <option value={0}>Sans limite</option>
        </DesignSystemSelect>
      </label>
      <Button variant="secondary" onClick={launch}>{phase === 'ready' ? 'Rechercher une meilleure solution' : 'Relancer la recherche approfondie'}</Button>
    </>}
  </section>;
}
