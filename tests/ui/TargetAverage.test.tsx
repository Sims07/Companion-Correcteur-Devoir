// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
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
