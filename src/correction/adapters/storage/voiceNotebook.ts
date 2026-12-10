import { parseStoredNotebook, type Notebook } from '../../domain/voiceNotebook.ts';
import type { VoiceNotebookPort } from '../../ports/voiceNotebook.ts';

// Existing backup/restore collects keys in the companion-correcteur namespace.
const keyFor = (id: string) => 'companion-correcteur:voice-notebook:v1:' + encodeURIComponent(id);

export function createVoiceNotebookStorage(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>):
  Pick<VoiceNotebookPort, 'load' | 'save' | 'remove'> {
  function load(id: string): Notebook | null {
    const raw = storage.getItem(keyFor(id));
    if (raw === null) return null;
    try {
      return parseStoredNotebook(JSON.parse(raw), id);
    } catch {
      throw new Error('Le Carnet enregistré ne peut pas être lu. Les données existantes n’ont pas été écrasées.');
    }
  }
  return {
    load,
    save(next, expectedRevision) {
      if ((load(next.assignmentId)?.revision ?? null) !== expectedRevision) {
        throw new Error('Le Carnet a changé dans une autre fenêtre. Rouvrez-le avant de modifier les points.');
      }
      if (expectedRevision !== null && next.revision !== expectedRevision + 1) {
        throw new Error('Cette modification du Carnet n’est plus à jour.');
      }
      const record = parseStoredNotebook(next, next.assignmentId);
      storage.setItem(keyFor(next.assignmentId), JSON.stringify(record));
    },
    remove(id) { storage.removeItem(keyFor(id)); },
  };
}
