import type { DiagramLabArchiveRepository } from '../../../evaluation/ports/diagramLabArchiveRepository.ts';

export const inactiveDiagramLabArchive: DiagramLabArchiveRepository = {
  save: async () => undefined,
  list: async () => [],
};
