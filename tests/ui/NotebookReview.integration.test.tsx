// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { NotebookPdf } from '../../src/correction/ui/NotebookReview.tsx';
import type { LocalCorrection } from '../../src/correction/domain/localCorrection.ts';

const correction = { id: 'a', imagesDeferred: true } as LocalCorrection;
const full = { ...correction, snapshot: {
  images: [{ base64: 'AA==', mimeType: 'image/png' }], proposal: { criteria: [] },
  review: [], rubric: { criteria: [] }, maximumPoints: 4, assignmentTitle: 'Examen',
} } as unknown as LocalCorrection;

async function setup() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  const root = createRoot(container);
  const loadCorrection = vi.fn(async () => full);
  const exportPdf = vi.fn(async () => new Blob());
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:test', revokeObjectURL: () => {} });
  await act(async () => root.render(<NotebookPdf correction={correction} label="A" disabled={false}
    changed loadCorrection={loadCorrection} exportPdf={exportPdf} />));
  return { root, container, loadCorrection, exportPdf, click, button: container.querySelector('button')! };
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

test('le PDF archivé charge uniquement sur demande, une seule fois, puis permet de réessayer', async () => {
  const { root, container, loadCorrection, exportPdf, click, button } = await setup();
  expect(button.textContent).toContain('archivé');
  expect(loadCorrection).not.toHaveBeenCalled();
  loadCorrection.mockRejectedValueOnce(new Error());
  await act(async () => { button.click(); button.click(); });
  expect(loadCorrection).toHaveBeenCalledTimes(1);
  expect(container.querySelector('[role=alert]')).toBeTruthy();
  await act(async () => button.click());
  expect(exportPdf).toHaveBeenCalledTimes(1);
  expect(click).toHaveBeenCalledTimes(1);
  await act(async () => root.unmount());
});

test('annuler pendant la lecture empêche un téléchargement tardif', async () => {
  const { root, container, loadCorrection, exportPdf, button } = await setup();
  let resolve!: (value: LocalCorrection) => void;
  const promise = new Promise<LocalCorrection>(done => { resolve = done; });
  loadCorrection.mockReturnValueOnce(promise);
  await act(async () => button.click());
  expect(button.disabled).toBe(true);
  await act(async () => container.querySelectorAll('button')[1].click());
  await act(async () => resolve(full));
  expect(exportPdf).not.toHaveBeenCalled();
  await act(async () => root.unmount());
});
