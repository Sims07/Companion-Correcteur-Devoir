// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { searchDifficulty } from '../../src/correction/ui/DeepSearch.tsx';
import { TargetAverage } from '../../src/correction/ui/TargetAverage.tsx';
import { createNotebook } from '../../src/correction/domain/voiceNotebook.ts';

it('blocks duplicate searches, ignores late responses and allows retry after failure', async () => {
  const notebook = createNotebook('ds',['a','b'].map(id => ({id,label:id,maxPoints:10})));
  notebook.copies = [{id:'m',label:'Mia',points:{a:8,b:2}}];
  const workers: FakeWorker[] = [];
  class FakeWorker {
    constructor() { workers.push(this); }
    postMessage = vi.fn();
    terminate = vi.fn();
    onerror!: () => void;
    onmessage!: (event:{data:unknown[]}) => void;
  }
  vi.useFakeTimers();
  vi.stubGlobal('Worker',FakeWorker);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const host = document.createElement('div');
  const root = createRoot(host);
  const button = (name:string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent === name)!;
  try {
    await act(async () => root.render(<TargetAverage notebook={notebook} onSelection={vi.fn()} />));
    await act(async () => vi.advanceTimersByTimeAsync(400));
    await act(async () => vi.advanceTimersByTimeAsync(400));
    expect(workers).toHaveLength(1);
    expect(host.querySelector('input')?.disabled).toBe(true);
    await act(async () => button('Arrêter').click());
    expect(workers[0].terminate).toHaveBeenCalledOnce();
    await act(async () => workers[0].onmessage({data:[]}));
    expect(host.textContent).toContain('Recherche arrêtée');
    await act(async () => { const retry = button('Relancer la recherche'); retry.click(); retry.click(); });
    await act(async () => workers[1].onerror());
    expect(host.textContent).toContain('Échec du calcul');
    await act(async () => { const retry = button('Relancer la recherche'); retry.click(); retry.click(); });
    await act(async () => workers[2].onmessage({data:[]}));
    expect(host.textContent).toContain('Aucune amélioration');
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it('retains the best intermediate result across tabs, ignores late proofs and resets on input change', async () => {
  const notebook = createNotebook('ds',['a','b'].map(id => ({id,label:id,maxPoints:10})));
  notebook.copies = [{id:'m',label:'Mia',points:{a:8,b:2}}];
  const workers: FakeWorker[] = [];
  class FakeWorker {
    constructor() { workers.push(this); }
    postMessage = vi.fn();
    terminate = vi.fn();
    onerror!: () => void;
    onmessage!: (event:{data:unknown}) => void;
  }
  vi.useFakeTimers();
  vi.stubGlobal('Worker',FakeWorker);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const host = document.createElement('div');
  const root = createRoot(host);
  const select = vi.fn();
  const button = (name:string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent === name)!;
  const render = (visible:boolean) => root.render(<TargetAverage visible={visible} notebook={notebook} onSelection={select} />);
  const best = { values:[11.5,8.5], average:10.9, count:2, gain:0.9, losses:0, movement:300 };
  try {
    await act(async () => render(true));
    await act(async () => vi.advanceTimersByTimeAsync(400));
    await act(async () => workers[0].onmessage({data:[]}));
    await act(async () => { const run = button('Rechercher une meilleure solution'); run.click(); run.click(); });
    expect(workers).toHaveLength(2);
    await act(async () => render(false));
    await act(async () => workers[1].onmessage({data:{best, done:false}}));
    await act(async () => render(true));
    expect(host.textContent).toContain('Vérification de l’optimalité');
    await act(async () => button('Arrêter et conserver la proposition').click());
    expect(workers[1].terminate).toHaveBeenCalledOnce();
    await act(async () => workers[1].onmessage({data:{best,done:true}}));
    expect(select).toHaveBeenLastCalledWith(best.values);
    expect(host.textContent).toContain('Optimalité non démontrée');
    await act(async () => button('Relancer la recherche approfondie').click());
    await act(async () => workers[2].onerror());
    expect(host.textContent).toContain('Calcul interrompu');
    await act(async () => button('Relancer la recherche approfondie').click());
    await act(async () => workers[3].onmessage({data:{best,done:true}}));
    expect(host.textContent).toContain('Cible exacte inaccessible');
    expect(host.textContent).toContain('Solution optimale démontrée');
    await act(async () => button('+').click());
    expect(host.textContent).not.toContain('Solution optimale démontrée');
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it('warns about the work implied by large searches and non-fixed totals', () => {
  expect(searchDifficulty(2,30,78,true)).toBe('low');
  expect(searchDifficulty(20,100,60,true)).toBe('high');
  expect(searchDifficulty(2,30,78,false)).toBe('high');
});

it('bounds deep search by default, keeps an intermediate result and rejects a late proof', async () => {
  const notebook = createNotebook('ds',['a','b'].map(id => ({id,label:id,maxPoints:10})));
  notebook.copies = [{id:'m',label:'Mia',points:{a:8,b:2}}];
  const workers: FakeWorker[] = [];
  class FakeWorker {
    constructor() { workers.push(this); }
    postMessage = vi.fn();
    terminate = vi.fn();
    onmessage!: (event:{data:unknown}) => void;
  }
  vi.useFakeTimers();
  vi.stubGlobal('Worker',FakeWorker);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const host = document.createElement('div');
  const root = createRoot(host);
  const select = vi.fn();
  const button = (name:string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent === name)!;
  const best = { values:[11.5,8.5], average:10.9, count:2, gain:0.9, losses:0, movement:300 };
  try {
    await act(async () => root.render(<TargetAverage notebook={notebook} onSelection={select} />));
    await act(async () => vi.advanceTimersByTimeAsync(400));
    await act(async () => workers[0].onmessage({data:[]}));
    expect(host.textContent).toContain('Recherche rapide recommandée');
    expect(host.querySelectorAll('select')[1].value).toBe('30');
    await act(async () => button('Rechercher une meilleure solution').click());
    await act(async () => workers[1].onmessage({data:{best, done:false}}));
    await act(async () => vi.advanceTimersByTimeAsync(29999));
    expect(workers[1].terminate).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(workers[1].terminate).toHaveBeenCalledOnce();
    expect(host.textContent).toContain('Temps maximal atteint');
    expect(host.textContent).toContain('Optimalité non démontrée');
    await act(async () => workers[1].onmessage({data:{best,done:true}}));
    expect(select).toHaveBeenLastCalledWith(best.values);
    expect(host.textContent).not.toContain('Solution optimale démontrée');
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
