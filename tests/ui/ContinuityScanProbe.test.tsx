// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import { ContinuityScanProbe } from '../../src/evaluation/ui/components/ContinuityScanProbe.tsx';

it('keeps a native file field and reports only ephemeral metadata, including empty files and repeated selections', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () => root.render(<ContinuityScanProbe />));
    const input = container.querySelector<HTMLInputElement>('input[type=file]')!;
    expect(input.accept).toContain('application/pdf');
    expect(input.accept).toContain('image/*');
    expect(input.hasAttribute('capture')).toBe(false);
    expect(input.multiple).toBe(false);
    expect(container.querySelector('label')?.htmlFor).toBe(input.id);
    expect(container.querySelector('[role=status]')?.textContent).toContain('En attente');
    async function select(file?: File) {
      Object.defineProperty(input, 'files', { configurable: true, value: file ? [file] : [] });
      await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    }
    const scan = new File(['%PDF-1.7'], 'scan.pdf', { type: 'application/pdf' });
    await select(scan);
    expect(container.querySelector('[role=status]')?.textContent).toContain('scan.pdf · application/pdf · 8 octets');
    expect(input.value).toBe('');
    await select(new File([], 'vide.pdf', { type: 'application/pdf' }));
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Fichier reçu mais vide');
    await select(scan);
    expect(container.querySelector('[role=status]')?.textContent).toContain('scan.pdf');
    await act(async () => container.querySelector('button')!.click());
    expect(container.querySelector('[role=status]')?.textContent).toContain('En attente');
    await select();
    expect(container.querySelector('[role=status]')?.textContent).toContain('En attente');
  } finally {
    await act(async () => root.unmount());
  }
});
