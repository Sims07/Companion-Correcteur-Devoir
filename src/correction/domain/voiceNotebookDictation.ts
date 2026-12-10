import type { Notebook } from './voiceNotebook.ts';

interface ScoreCommand { type: 'score'; copyId: string; questionId: string; points: number }

/**
 * Reads only a complete list of explicit numeric scores for the selected copy.
 * A name, a copy change, a correction or any unmatched words go to the interpreter.
 */
export function readExplicitNotebookScores(notebook: Notebook, text: string): ScoreCommand[] | null {
  const copyId = notebook.activeCopyId;
  if (!copyId || !notebook.copies.some(copy => copy.id === copyId)) return null;

  const input = text.trim().replace(/\.$/, '');
  const clause = /(\d{1,5}(?:[.,]\d{1,2})?)\s*points?\s+(?:pour|à)\s+la\s+question\s+([1-9]\d{0,2})/iy;
  const separator = /\s*(?:[,;]|\s+et)\s*/iy;
  const commands: ScoreCommand[] = [];
  const seen = new Set<string>();
  let position = 0;
  while (position < input.length && commands.length < 60) {
    clause.lastIndex = position;
    const match = clause.exec(input);
    if (!match) return null;
    const question = notebook.questions[Number(match[2]) - 1];
    if (!question || seen.has(question.id)) return null;
    seen.add(question.id);
    commands.push({ type: 'score', copyId, questionId: question.id, points: Number(match[1].replace(',', '.')) });

    if (clause.lastIndex === input.length) return commands;
    separator.lastIndex = clause.lastIndex;
    if (!separator.exec(input) || separator.lastIndex === input.length) return null;
    position = separator.lastIndex;
  }
  return null;
}
