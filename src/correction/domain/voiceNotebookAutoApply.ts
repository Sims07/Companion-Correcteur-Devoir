import { applyNotebookCommands, type Notebook } from './voiceNotebook.ts';

import { NotebookDictationError } from './voiceNotebookFeedback.ts';

export type DictatedPoint = { copyId: string; questionId: string; points: number };

/** A provider may set points, not erase them or bypass the existing atomic validation. */
export function resolveNotebookDictation(before: Notebook, input: unknown): {
  next: Notebook;
  written: DictatedPoint[];
  affected: string[];
} {
  const commands = (input as { commands?: unknown } | null)?.commands;
  if (Array.isArray(commands) && commands.some(command => command?.type === 'clear')) {
    throw new NotebookDictationError('Une dictée ne peut pas effacer de note.');
  }
  const next = applyNotebookCommands(before, input);
  const old = new Map(before.copies.map(copy => [copy.id, copy.points]));
  const written = next.copies.flatMap(copy => Object.entries(copy.points).flatMap(([questionId, points]) => {
    const previous = old.get(copy.id);
    return previous && Object.hasOwn(previous, questionId) && previous[questionId] === points
      ? [] : [{ copyId: copy.id, questionId, points }];
  }));
  const affected = [...new Set([before.activeCopyId, next.activeCopyId, ...written.map(point => point.copyId)]
    .filter((id): id is string => id !== null))];
  return { next, written, affected };
}
