import { normalizeGradeScore, sumGradeScores } from '../../shared/domain/scorePrecision.ts';
import type { Notebook, NotebookCopy } from './voiceNotebook.ts';

export const individualBonusLabel = 'Bonus professeur';

export function validIndividualBonus(value: unknown, maximum = Number.MAX_SAFE_INTEGER / 1000): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 &&
    value <= maximum && Number.isSafeInteger(Math.round(value * 1000)) && normalizeGradeScore(value) === value;
}

export function individualBonusPoints(copy: NotebookCopy): number {
  return copy.individualBonusPoints ?? 0;
}

/** Separate from the rubric: no question identity, AI criterion or redistribution. */
export function configureIndividualBonus(book: Notebook, enabled: boolean): Notebook {
  if (enabled === Boolean(book.individualBonusEnabled)) return book;
  return {
    ...book, individualBonusEnabled: enabled ? true : undefined,
    copies: enabled ? book.copies : book.copies.map(({ individualBonusPoints: _removed, ...copy }) => copy),
    revision: book.revision + 1,
  };
}

export function enterIndividualBonus(book: Notebook, copyId: string, value: number): Notebook {
  if (!book.individualBonusEnabled || !validIndividualBonus(value)) {
    throw new Error('Bonus invalide : saisissez un nombre positif ou nul avec trois décimales au plus.');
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
