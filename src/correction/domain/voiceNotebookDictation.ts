import { NotebookScoreAboveMaximumError, type Notebook } from './voiceNotebook.ts';

interface ScoreCommand { type: 'score'; copyId: string; questionId: string; points: number }
type NotebookCommand = ScoreCommand | { type: 'open'; copyId: string };

function numberedQuestion(notebook: Notebook, reference: string) {
  return notebook.questions.find((item, index) => (item.numero ?? String(index + 1)) === reference.toLowerCase());
}

const spokenPoints = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix'];

const scoreExpression = String.raw`\d{1,5}(?:[.,]\d{1,2})?|${spokenPoints.join('|')}`;
const singleScore = new RegExp(
  String.raw`^(${scoreExpression})(?:\s+points?)?\s+(?:pour|à)\s+la\s+question\s+([1-9]\d{0,2}(?:\.\d{1,3}){0,3}[a-z]?)\.?$`,
  'iu',
);

function explicitPoints(value: string): number {
  const word = spokenPoints.indexOf(value.toLocaleLowerCase('fr'));
  return word < 0 ? Number(value.replace(',', '.')) : word;
}

/** With the exact active-copy form, report excess even without a unit. Never write from this rule. */
export function rejectExplicitNotebookOverflow(notebook: Notebook, text: string): void {
  if (!notebook.activeCopyId || !notebook.copies.some(copy => copy.id === notebook.activeCopyId)) return;
  const match = singleScore.exec(text.trim());
  if (!match) return;
  const question = numberedQuestion(notebook, match[2]);
  const points = explicitPoints(match[1]);
  if (question && points > question.maxPoints) throw new NotebookScoreAboveMaximumError(points, question);
}

function copyName(value: string) {
  return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr');
}

// The whole sentence must express a single, explicit replacement; otherwise let LM Studio interpret it.
export function readExplicitNotebookRevision(notebook: Notebook, text: string): NotebookCommand[] | null {
  const match = /^pour la copie de (.{1,120}?),\s*(?:finalement\s+)?(?:je vais mettre|je mets)\s+(\d{1,5}(?:[.,]\d{1,2})?|zéro|un|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)\s+points?\s+pour la question\s+([1-9]\d{0,2}(?:\.\d{1,3}){0,3}[a-z]?)\.?$/iu.exec(text.trim());
  if (!match) return null;
  const question = numberedQuestion(notebook, match[3]);
  if (!question) return null;
  const spelling = copyName(match[1]);
  // Accept a single vowel + silent trailing h variation, not general approximate matching.
  const comparable = (value: string) => value.replace(/([aeiouy])h$/u, '$1');
  const matches = notebook.copies.filter(copy => comparable(copyName(copy.label)) === comparable(spelling));
  if (matches.length > 1) throw new Error('Aucun point modifié. Plusieurs noms de copies se ressemblent : sélectionnez la bonne copie et dictez les points sans son nom.');
  const copy = matches[0];
  if (!copy) return null;
  const points = explicitPoints(match[2]);
  const score: ScoreCommand = { type: 'score', copyId: copy.id, questionId: question.id, points };
  return copy.id === notebook.activeCopyId ? [score] : [{ type: 'open', copyId: copy.id }, score];
}

/**
 * Reads a complete list of numbered scores. A known, explicitly named copy
 * may come first. An omitted unit is allowed only in a list with an explicit
 * point unit somewhere; a tight comma must be followed by a distinct value.
 */
export function readExplicitNotebookScores(notebook: Notebook, text: string): NotebookCommand[] | null {
  let input = text.trim().replace(/\.$/, '');
  const named = /^pour (?:la copie de )?([^,;]{1,120}),\s*/iu.exec(input);
  let copyId = notebook.activeCopyId;
  if (named) {
    const matches = notebook.copies.filter(copy => copyName(copy.label) === copyName(named[1]));
    if (matches.length !== 1) return null;
    copyId = matches[0].id;
    input = input.slice(named[0].length);
  }
  if (!copyId || !notebook.copies.some(copy => copy.id === copyId)) return null;

  const clause = /(\d{1,5}(?:[.,]\d{1,2})?)(?:\s*(points?))?\s+(?:pour|à)\s+la\s+question\s+([1-9]\d{0,2}(?:\.\d{1,3}){0,3}(?:[a-z](?![a-z]))?)/iy;
  const separator = /\s*(?:[,;]|\s+et)\s*/iy;
  const commands: ScoreCommand[] = [];
  const seen = new Set<string>();
  let position = 0;
  let explicitUnit = false;
  let tightComma = false;
  const maximumScores = copyId === notebook.activeCopyId ? 60 : 59;
  while (position < input.length && commands.length < maximumScores) {
    clause.lastIndex = position;
    const match = clause.exec(input);
    if (!match) return null;
    const [, value, unit, rank] = match;
    // In 'question 1,1,5 pour la question 2', the first comma is a
    // separator and the second belongs to the decimal. Do not treat
    // a bare 'question 1,5 pour...' as if the separation were explicit.
    if (tightComma && !unit && !value.includes(',')) return null;
    explicitUnit ||= Boolean(unit);
    const question = numberedQuestion(notebook, rank);
    if (!question || seen.has(question.id)) return null;
    seen.add(question.id);
    commands.push({ type: 'score', copyId, questionId: question.id, points: Number(value.replace(',', '.')) });

    if (clause.lastIndex === input.length) {
      if (!explicitUnit) return null;
      return copyId === notebook.activeCopyId ? commands : [{ type: 'open', copyId }, ...commands];
    }
    separator.lastIndex = clause.lastIndex;
    const delimiter = separator.exec(input);
    if (!delimiter || separator.lastIndex === input.length) return null;
    tightComma = delimiter[0] === ',';
    position = separator.lastIndex;
  }
  return null;
}
