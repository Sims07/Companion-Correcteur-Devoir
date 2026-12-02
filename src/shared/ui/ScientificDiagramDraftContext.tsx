import { createContext, useContext, type ReactNode } from 'react';
import type { ScientificDiagramDraftRepository } from '../ports/scientificDiagramDraft.ts';

const unavailable = async (): Promise<never> => { throw new Error('Dépôt de brouillons non configuré.'); };
const Context = createContext<ScientificDiagramDraftRepository>({
  loadScientificDiagramDraft: unavailable, saveScientificDiagramDraft: unavailable, clearScientificDiagramDraft: unavailable,
});
export function ScientificDiagramDraftProvider({ repository, children }: { repository: ScientificDiagramDraftRepository; children: ReactNode }) {
  return <Context.Provider value={repository}>{children}</Context.Provider>;
}
export function useScientificDiagramDraftRepository(): ScientificDiagramDraftRepository { return useContext(Context); }
