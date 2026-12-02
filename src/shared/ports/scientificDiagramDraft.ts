export type ScientificDiagramDraftId = 'teacher-direct' | 'personal-lab' | `foreground-correction:${string}`;

export interface ScientificDiagramDraftRepository {
  loadScientificDiagramDraft<T>(id: ScientificDiagramDraftId): Promise<T | null>;
  saveScientificDiagramDraft<T>(id: ScientificDiagramDraftId, draft: T): Promise<void>;
  clearScientificDiagramDraft(id: ScientificDiagramDraftId): Promise<void>;
}
