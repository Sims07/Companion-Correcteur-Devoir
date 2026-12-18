// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { useScopedArchive } from '../../src/shell/ui/useScopedArchive.ts';
import { useNavigationPerformance } from '../../src/shell/ui/useNavigationPerformance.ts';

it('loads only on entry, discards late results, replays writes, and releases rows on exit', async () => {
  const host = document.createElement('div');
  const root = createRoot(host);
  const resolvers: Array<(rows: string[]) => void> = [];
  const load = vi.fn(() => new Promise<string[]>(resolve => resolvers.push(resolve)));
  const onError = vi.fn();
  let update!: (change: (rows: string[]) => string[]) => void;
  function View({ enabled }: { enabled: boolean }) {
    const archive = useScopedArchive(enabled, load, onError);
    update = archive.update;
    return <span>{archive.rows.join(',')}</span>;
  }
  try {
    await act(async () => root.render(<View enabled={false} />));
    expect(load).not.toHaveBeenCalled();
    await act(async () => root.render(<View enabled />));
    expect(load).toHaveBeenCalledTimes(1);
    await act(async () => root.render(<View enabled={false} />));
    await act(async () => resolvers[0](['stale']));
    expect(host.textContent).toBe('');
    await act(async () => root.render(<View enabled />));
    await act(async () => update(rows => [...rows, 'new']));
    await act(async () => resolvers[1](['persisted']));
    expect(host.textContent).toBe('persisted,new');
    await act(async () => update(rows => rows.filter(row => row !== 'persisted')));
    expect(host.textContent).toBe('new');
    await act(async () => root.render(<View enabled={false} />));
    await act(async () => update(rows => [...rows, 'saved-outside']));
    expect(host.textContent).toBe('');
    await act(async () => root.render(<View enabled />));
    await act(async () => resolvers[2](['new', 'saved-outside']));
    expect(host.textContent).toBe('new,saved-outside');
  } finally { await act(async () => root.unmount()); }
});

it('records only the last completed navigation frame and cancels superseded samples', async () => {
  const host = document.createElement('div');
  const root = createRoot(host);
  const callbacks = new Map<number, FrameRequestCallback>();
  let next = 0;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { callbacks.set(++next, cb); return next; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => callbacks.delete(id));
  const measure = vi.fn();
  const clearMeasures = vi.fn();
  vi.stubGlobal('performance', { now: () => 10, measure, clearMeasures });
  function View({ route }: { route: string }) { useNavigationPerformance(route); return null; }
  try {
    await act(async () => root.render(<View route="private-id-1" />));
    await act(async () => root.render(<View route="private-id-2" />));
    expect(callbacks.has(1)).toBe(false);
    callbacks.get(2)!(10);
    expect(clearMeasures).toHaveBeenCalledWith('companion:navigation-post-commit-frame');
    expect(measure).toHaveBeenCalledExactlyOnceWith('companion:navigation-post-commit-frame', { start: 10, end: 10 });
  } finally { await act(async () => root.unmount()); vi.unstubAllGlobals(); }
});
