import { applyNotebookCommands, type Notebook, type NotebookOverflow } from './voiceNotebook.ts';

import { NotebookDictationError } from './voiceNotebookFeedback.ts';

export type DictatedPoint = { copyId: string; questionId: string; points: number };

/** Only an unambiguous over-maximum score can be skipped. All resulting writes remain atomic. */
export function resolveNotebookDictation(before: Notebook, input: unknown): {
  next: Notebook;
  written: DictatedPoint[];
  affected: string[];
  rejected: NotebookOverflow[];
} {
  const commands = (input as { commands?: unknown } | null)?.commands;
  if (Array.isArray(commands) && commands.some(command => command?.type === 'clear')) {
    throw new NotebookDictationError('Une dictée ne peut pas effacer de note.');
  }
  const key = (copyId: unknown, questionId: unknown) => JSON.stringify([copyId, questionId]);
  const overflows = new Map<string, NotebookOverflow>();
  const proposed = applyNotebookCommands(before, input, rejected =>
    overflows.set(key(rejected.copyId, rejected.questionId), rejected));
  const rejected = [...overflows.values()];
  let next = proposed;
  if (rejected.length && Array.isArray(commands)) {
    // At this point the entire original list was checked, including copy order and questions.
    // Re-run the remaining commands to leave any existing score for a refused cell untouched,
    // even if the same cell also occurred earlier in the list with a valid value.
    const allowed = commands.filter(command =>
      command.type !== 'score' || !overflows.has(key(command.copyId, command.questionId)));
    next = allowed.some(command => command.type === 'score')
      ? applyNotebookCommands(before, { needsClarification: false, commands: allowed }) : before;
  }
  const old = new Map(before.copies.map(copy => [copy.id, copy.points]));
  const written = next.copies.flatMap(copy => Object.entries(copy.points).flatMap(([questionId, points]) => {
    const previous = old.get(copy.id);
    return previous && Object.hasOwn(previous, questionId) && previous[questionId] === points
      ? [] : [{ copyId: copy.id, questionId, points }];
  }));
  const affected = [...new Set([before.activeCopyId, next.activeCopyId, ...written.map(point => point.copyId), ...rejected.map(point => point.copyId)]
    .filter((id): id is string => id !== null))];
  return { next, written, affected, rejected };
}
