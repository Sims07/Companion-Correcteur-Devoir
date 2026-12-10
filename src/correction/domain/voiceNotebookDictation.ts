import type { Notebook } from './voiceNotebook.ts';

interface ScoreCommand { type: 'score'; copyId: string; questionId: string; points: number }
type NotebookCommand = ScoreCommand | { type: 'open'; copyId: string };

const spokenPoints = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix'];

function copyName(value: string) {
  return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr');
}

// The whole sentence must express a single, explicit replacement; otherwise let LM Studio interpret it.
export function readExplicitNotebookRevision(notebook: Notebook, text: string): NotebookCommand[] | null {
  const match = /^pour la copie de (.{1,120}?),\s*(?:finalement\s+)?(?:je vais mettre|je mets)\s+(\d{1,5}(?:[.,]\d{1,2})?|zéro|un|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)\s+points?\s+pour la question\s+([1-9]\d{0,2})\.?$/iu.exec(text.trim());
  if (!match) return null;
  const question = notebook.questions[Number(match[3]) - 1];
  if (!question) return null;
  const spelling = copyName(match[1]);
  // Accept a single vowel + silent trailing h variation, not general approximate matching.
  const comparable = (value: string) => value.replace(/([aeiouy])h$/u, '$1');
  const matches = notebook.copies.filter(copy => comparable(copyName(copy.label)) === comparable(spelling));
  if (matches.length > 1) throw new Error('Aucun point modifié. Plusieurs noms de copies se ressemblent : sélectionnez la bonne copie et dictez les points sans son nom.');
  const copy = matches[0];
  if (!copy) return null;
  const word = spokenPoints.indexOf(match[2].toLocaleLowerCase('fr'));
  const points = word < 0 ? Number(match[2].replace(',', '.')) : word;
  const score: ScoreCommand = { type: 'score', copyId: copy.id, questionId: question.id, points };
  return copy.id === notebook.activeCopyId ? [score] : [{ type: 'open', copyId: copy.id }, score];
}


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
