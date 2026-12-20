// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { NotebookExplanation, NotebookPdf } from '../../src/correction/ui/NotebookReview.tsx';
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

test('la consultation ouvre la page indiquée et seule la sauvegarde explicite modifie le carnet', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  document.body.append(container);
  const dialog = HTMLDialogElement.prototype;
  const originalShow = dialog.showModal;
  const originalClose = dialog.close;
  dialog.showModal = function () { this.open = true; };
  dialog.close = function () { this.open = false; };
  const root = createRoot(container);
  const question = { id: 'phase', label: 'Phase', maxPoints: 4 };
  const criterion = { criterionId: 'phase', points: 2, pageNumber: 2, rationale: 'Alignement absent' };
  const summary = { ...correction, snapshot: { ...full.snapshot,
    proposal: { criteria: [criterion] }, review: [criterion], images: [],
  } } as unknown as LocalCorrection;
  const save = vi.fn(() => true);
  const loadCorrection = vi.fn(async () => ({ ...full, snapshot: { ...full.snapshot!,
    images: [...full.snapshot!.images, ...full.snapshot!.images],
  } }));
  const click = async (label: string) => {
    const target = Array.from(container.querySelectorAll('button')).find(button => button.textContent === label);
    expect(target).toBeTruthy();
    await act(async () => target!.click());
  };
  try {
    await act(async () => root.render(<NotebookExplanation correction={summary} question={question}
      questions={[question]} copy={{ id: 'student', label: 'A', points: { phase: 2 } }}
      loadCorrection={loadCorrection} disabled={false} save={save} />));
    expect(loadCorrection).not.toHaveBeenCalled();
    await click('Voir sur la copie');
    expect(container.querySelector('img')?.alt).toContain('page 2');
    await click('Page précédente');
    expect(container.querySelector('img')?.alt).toContain('page 1');
    await click('Retour au carnet');
    expect(container.querySelector('img')).toBeNull();
    expect(save).not.toHaveBeenCalled();
    await click('Voir sur la copie');
    await click('Modifier la note');
    const input = container.querySelector('input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '3,5');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click('Enregistrer la note');
    expect(save).toHaveBeenCalledWith('student', 'phase', '3,5');
    expect(container.querySelector('dialog')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    dialog.showModal = originalShow;
    dialog.close = originalClose;
  }
});
