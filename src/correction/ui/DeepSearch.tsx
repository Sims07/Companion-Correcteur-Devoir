import { useEffect, useRef, useState } from 'react';
import { Button, StatusNotice } from '../../shared/ui/design-system/index.ts';
import type { SearchRequest, SearchUpdate } from '../domain/scaleSearch.ts';
import type { Scenario } from '../domain/targetAverage.ts';

type Phase = 'ready' | 'running' | 'stopped' | 'done' | 'failed';

export function useDeepSearch() {
  const worker = useRef<Worker | null>(null);
  const [phase,setPhase] = useState<Phase>('ready');
  const [seconds,setSeconds] = useState(0);
  const [best,setBest] = useState<Scenario>();
  const running = phase === 'running';

  function finish(state: Phase) {
    worker.current?.terminate();
    worker.current = null;
    setPhase(state);
  }
  useEffect(() => () => { worker.current?.terminate(); worker.current = null; },[]);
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
      job.postMessage(request);
    } catch { finish('failed'); }
  }

  return { running, phase, seconds, best, start, stop: () => finish('stopped'),
    clear: () => { finish('ready'); setBest(undefined); } };
}

export function DeepSearch({ search, launch, target }: {
  search: ReturnType<typeof useDeepSearch>; launch: () => void; target?: number;
}) {
  const { phase, seconds, best } = search;
  return <section className="target-controls">
    <h4>Recherche approfondie</h4>
    <small className="target-help">{target === undefined ?
      'Maximiser la moyenne finale avec le plafond choisi, par centième de point.' :
      'Approcher la moyenne souhaitée au plus près. À égalité, limiter les baisses, puis les changements de barème et le gain maximal.'}
      {' '}Le calcul local peut prendre plusieurs minutes ou davantage.</small>
    {phase === 'running' ? <>
      <p role="status">Vérification de l’optimalité · {seconds} s</p>
      <Button variant="secondary" onClick={search.stop}>Arrêter et conserver la proposition</Button>
    </> : phase === 'done' && best ? <StatusNotice tone="success">
      {target !== undefined && Math.abs(best.average-target)>1e-10 ?
        'Cible exacte inaccessible avec ces contraintes. ' : ''}
      {best.count ? 'Solution optimale démontrée.' : 'Le barème actuel est optimal.'}
    </StatusNotice> : <>
      {phase === 'failed' && <StatusNotice tone="error">Calcul interrompu. La proposition disponible est conservée.</StatusNotice>}
      {phase === 'stopped' && <StatusNotice tone="info">Recherche arrêtée. Optimalité non démontrée.</StatusNotice>}
      <Button variant="secondary" onClick={launch}>{phase === 'ready' ? 'Rechercher une meilleure solution' : 'Relancer la recherche approfondie'}</Button>
    </>}
  </section>;
}
