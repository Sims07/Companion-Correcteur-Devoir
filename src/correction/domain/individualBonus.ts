import { normalizeGradeScore, sumGradeScores } from '../../shared/domain/scorePrecision.ts';
import type { Notebook, NotebookCopy } from './voiceNotebook.ts';

export const individualBonusLabel = 'Bonus professeur';

export function validIndividualBonus(value: unknown, maximum: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 &&
    value <= maximum && normalizeGradeScore(value) === value;
}

export function individualBonusPoints(copy: NotebookCopy): number {
  return copy.individualBonusPoints ?? 0;
}

/** Separate from the rubric: no question identity, AI criterion or redistribution. */
export function configureIndividualBonus(book: Notebook, maxPoints: number | null): Notebook {
  if (maxPoints !== null && (!validIndividualBonus(maxPoints, 10000) || maxPoints === 0)) {
    throw new Error('Choisissez un maximum positif, avec trois décimales au plus.');
  }
  if (maxPoints === book.individualBonusMax || (maxPoints === null && book.individualBonusMax === undefined)) return book;
  if (maxPoints !== null && book.copies.some(copy => individualBonusPoints(copy) > maxPoints)) {
    throw new Error('Des bonus attribués dépassent ce maximum. Modifiez ces bonus avant de réduire le maximum.');
  }
  return {
    ...book, individualBonusMax: maxPoints ?? undefined,
    copies: maxPoints === null ? book.copies.map(({ individualBonusPoints: _removed, ...copy }) => copy) : book.copies,
    revision: book.revision + 1,
  };
}

export function enterIndividualBonus(book: Notebook, copyId: string, value: number): Notebook {
  if (book.individualBonusMax === undefined || !validIndividualBonus(value, book.individualBonusMax)) {
    throw new Error('Bonus invalide : respectez le maximum et les trois décimales.');
  }
  const copy = book.copies.find(item => item.id === copyId);
  if (!copy) throw new Error('Cette copie ne figure pas dans le carnet.');
  if (individualBonusPoints(copy) === value) return book;
  return { ...book, revision: book.revision + 1, copies: book.copies.map(item =>
    item.id === copyId ? { ...item, individualBonusPoints: value } : item) };
}

/** The teacher bonus never increases the reference maximum. Existing uncapped question bonuses remain intact. */
export function totalWithIndividualBonus(base: number, bonus: number, maximum: number, capped: boolean): number {
  const withBonus = sumGradeScores([base, Math.min(bonus, Math.max(0, normalizeGradeScore(maximum - base)))]);
  return capped ? Math.min(maximum, withBonus) : withBonus;
}
