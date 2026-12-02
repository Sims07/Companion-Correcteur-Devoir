// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type { ImageInput } from '../../src/shared/domain/imageInput.ts';
import type { ScientificDiagramDraftRepository, ScientificDiagramDraftId } from '../../src/shared/ports/scientificDiagramDraft.ts';
import { ScientificDiagramDraftProvider } from '../../src/shared/ui/ScientificDiagramDraftContext.tsx';
import { useScientificDiagramDraft } from '../../src/shared/ui/useScientificDiagramDraft.ts';

type Draft = { images: ImageInput[]; question: string };
const saved: Draft = { images: [{ mimeType: 'image/png', base64: 'cGhvdG8=' }], question: 'Mitose' };
const initial: Draft = { images: [], question: '' };

it('hydrates, flushes and clears the exact draft through the injected repository', async () => {
  const values = new Map<ScientificDiagramDraftId, unknown>([['teacher-direct', saved]]);
  const write = vi.fn();
  const clear = vi.fn();
  const repository: ScientificDiagramDraftRepository = {
    async loadScientificDiagramDraft<T>(id: ScientificDiagramDraftId) { return (values.get(id) ?? null) as T | null; },
    async saveScientificDiagramDraft<T>(id: ScientificDiagramDraftId, draft: T) { write(id, draft); values.set(id, draft); },
    async clearScientificDiagramDraft(id) { clear(id); values.delete(id); },
  };
  const host = document.createElement('div');
  const root = createRoot(host);
  const onRestore = vi.fn();
  let state: ReturnType<typeof useScientificDiagramDraft<Draft>>;
  function Probe() {
    state = useScientificDiagramDraft('teacher-direct', initial, onRestore);
    return null;
  }
  try {
    await act(async () => { root.render(<ScientificDiagramDraftProvider repository={repository}><Probe /></ScientificDiagramDraftProvider>); });
    expect(onRestore).toHaveBeenCalledWith(saved);
    expect(state!.ready).toBe(true);
    await act(async () => { await state!.persistNow(saved); });
    expect(write).toHaveBeenLastCalledWith('teacher-direct', saved);
    expect(values.get('teacher-direct')).toEqual(saved);
    expect(state!.canUseDraft).toBe(true);
    await act(async () => { await state!.discard(); });
    expect(clear).toHaveBeenCalledWith('teacher-direct');
    expect(values.has('teacher-direct')).toBe(false);
  } finally { await act(async () => { root.unmount(); }); }
});

it('does not save or allow inference when the repository cannot restore a draft', async () => {
  const host = document.createElement('div');
  const root = createRoot(host);
  const write = vi.fn();
  const repository: ScientificDiagramDraftRepository = {
    loadScientificDiagramDraft: async () => { throw new Error('lecture impossible'); },
    saveScientificDiagramDraft: async (id, value) => { write(id, value); },
    clearScientificDiagramDraft: async () => {},
  };
  let state: ReturnType<typeof useScientificDiagramDraft<Draft>>;
  function Probe() {
    state = useScientificDiagramDraft('teacher-direct', initial, () => {});
    return null;
  }
  try {
    await act(async () => { root.render(<ScientificDiagramDraftProvider repository={repository}><Probe /></ScientificDiagramDraftProvider>); });
    expect(state!.status).toBe('error');
    expect(state!.canUseDraft).toBe(false);
    await expect(state!.persistNow()).rejects.toThrow();
    expect(write).not.toHaveBeenCalled();
  } finally { await act(async () => { root.unmount(); }); }
});
