// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { ScanRelayProvider } from '../../src/evaluation/ui/ScanRelayContext.tsx';
import { scanRelayClient } from '../../src/evaluation/adapters/scan/scanRelayClient.ts';
import { LocalScanProbe } from '../../src/evaluation/ui/components/LocalScanProbe.tsx';

it('rejects non-HTTPS addresses, prevents duplicate launches and stops an asynchronous verification', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  let rejectFetch: (reason: unknown) => void = () => undefined;
  const fetchMock = vi.fn((_url: unknown, init?: RequestInit) => new Promise<Response>((_resolve,reject) => {
    rejectFetch = reject;
    init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted','AbortError')));
  }));
  vi.stubGlobal('fetch', fetchMock);
  try {
    await act(async () => root.render(<ScanRelayProvider relay={scanRelayClient}><LocalScanProbe /></ScanRelayProvider>));
    const input = container.querySelector<HTMLInputElement>('input')!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!;
    const buttons = () => [...container.querySelectorAll('button')];
    await act(async () => buttons()[0].click());
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => {
      setValue.call(input,'https://mac-mini.local:9443');
      input.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await act(async () => buttons()[0].click());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(buttons()[0].disabled).toBe(true);
    await act(async () => buttons().find(b => b.textContent === 'Arrêter')!.click());
    expect(container.textContent).toContain('Test arrêté');
    expect(buttons()[0].disabled).toBe(false);
  } finally {
    rejectFetch(new Error('cleanup'));
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
