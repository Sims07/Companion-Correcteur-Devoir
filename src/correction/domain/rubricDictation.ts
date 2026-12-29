import { getRubricSubcriteria, type RubricCriterion } from './rubric.ts';
import { validQuestionNumbers } from './voiceNotebook.ts';
import { notebookQuestions } from './notebookRoster.ts';

const words = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix',
  'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix sept', 'dix huit', 'dix neuf', 'vingt'];

function normalize(text: string) {
  return text.toLocaleLowerCase('fr').replace(/[’']/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function numbers(text: string) {
  return text.toLocaleLowerCase('fr').replace(/(?<=\p{L})-(?=\p{L})/gu, ' ').replace(/\bune\b/g, 'un')
    .replace(new RegExp(`(?<!\\p{L})(${[...words].reverse().join('|')})(?!\\p{L})`, 'gu'), word => String(words.indexOf(word)))
    .replace(/\s+virgule\s+/g, '.').replace(/(\d),(\d)/g, '$1.$2');
}

function pointValues(text: string) {
  return [...text.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)\s*(?:points?|pts?)\b/g)].map(match => Number(match[1]));
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function refuse(): never {
  throw new Error('Barème inchangé. Précisez le numéro de la question, son intitulé ou ses points.');
}

/** Validate the entire patch before publishing it. Existing IDs and teaching details stay local. */
export function applyRubricDictation(current: readonly RubricCriterion[], text: string, response: unknown,
  newId: () => string): RubricCriterion[] {
  if (!object(response) || response.ambiguous !== false || !Array.isArray(response.changes)
    || response.changes.length > 100 || !validQuestionNumbers(notebookQuestions(current))) refuse();
  const next = [...current];
  const spoken = numbers(text);
  const count = response.count;
  if (/(?:moins\s+|[-−]\s*)\d+(?:\.\d+)?\s*(?:points?|pts?)\b/u.test(spoken)) refuse();
  function append() {
    if (next.length >= 100) refuse();
    next.push({ id: newId(), title: '', description: '', maxPoints: 0, pointsPending: true });
  }
  if (count !== null) {
    if (typeof count !== 'number' || !Number.isInteger(count) || count < Math.max(1, current.length) || count > 100 ||
      !new RegExp(`\\b${count}\\s+questions?\\b`).test(spoken)) refuse();
    while (next.length < count) append();
  }
  const seen = new Set<string>();
  const references = [...spoken.matchAll(/\bquestion\s+(\d+(?:\.\d+)*)/g)];
  const allExplicit = references.length > 0 && references.length === response.changes.length;
  const normalizedText = ` ${normalize(text)} `;
  const values = pointValues(spoken);
  // For a list of numbered questions, a maximum must belong to its own clause.
  const clauses = references.map((match, i) => pointValues(spoken.slice(match.index, references[i + 1]?.index)));
  const numberedList = allExplicit && references.length > 1 && clauses.every(points => points.length === 1);
  for (const change of response.changes) {
    if (!object(change)) refuse();
    const { numero, title, points } = change;
    if (typeof numero !== 'string' || seen.has(numero) || (title === null && points === null)) refuse();
    const reference = references.findIndex(match => match[1] === numero);
    if (allExplicit && reference < 0) refuse();
    if (numberedList && points !== clauses[reference][0]) refuse();
    seen.add(numero);
    let index = next.findIndex((q, i) => (q.questionNumber ?? String(i + 1)) === numero);
    if (index < 0) {
      if (count !== null || numero !== String(next.length + 1)) refuse();
      index = next.length;
      append();
    }
    const before = next[index];
    const updated = { ...before };
    if (title !== null) {
      if (typeof title !== 'string' || !normalize(title) || title.length > 320 ||
        !normalizedText.includes(` ${normalize(title)} `)) refuse();
      updated.title = title.trim();
    }
    if (points !== null) {
      if (typeof points !== 'number' || !Number.isFinite(points) || points < 0 || points > 10000 ||
        Math.abs(Math.round(points * 1000) - points * 1000) > 1e-7 || !values.includes(points)) refuse();
      values.splice(values.indexOf(points), 1);
      if (getRubricSubcriteria(before).length && before.maxPoints !== points) {
        throw new Error('Barème inchangé. Modifiez les points de cette question dans ses sous-critères.');
      }
      updated.maxPoints = points;
      delete updated.pointsPending;
    }
    if (updated.title !== before.title || updated.maxPoints !== before.maxPoints ||
        updated.pointsPending !== before.pointsPending) next[index] = updated;
  }
  if (!next.some((row, i) => row !== current[i]) || !validQuestionNumbers(notebookQuestions(next))) refuse();
  return next;
}
