import { individualBonusLabel, individualBonusPoints, totalWithIndividualBonus } from './individualBonus.ts';
import { normalizeGradeScore, sumGradeScores } from '../../shared/domain/scorePrecision.ts';
import { reweightNotebook, type Notebook } from './voiceNotebook.ts';

export interface Bonus {
  capped: boolean;
  steps: { id: string; before: number[] }[];
}

export function isBonus(book: Notebook, id: string) {
  return book.bonus?.steps.some(step => step.id === id) ?? false;
}

export function bonusMaximum(book: Notebook) {
  return sumGradeScores(book.questions.filter(q => isBonus(book, q.id)).map(q => q.maxPoints));
}

export function eligible(book: Notebook, id: string) {
  return book.questions.filter(q => q.id !== id && q.maxPoints > 0 && !isBonus(book, q.id));
}

/** Keep the established cent grid unless a thousandth is actually needed. */
export function bonusAllocationStep(book: Notebook, id: string, shares?: ReadonlyMap<string, number>) {
  const maximum = book.questions.find(q => q.id === id)?.maxPoints ?? 0;
  return [maximum, ...shares?.values() ?? []].some(v => Math.round(v * 100) / 100 !== v) ? 0.001 : 0.01;
}

export function suggestBonus(book: Notebook, id: string) {
  const complete = book.copies.filter(c => book.questions.every(q => Object.hasOwn(c.points, q.id)));
  const ranked = eligible(book, id).map(q => ({
    id: q.id, rate: sumGradeScores(complete.map(c => c.points[q.id])) / q.maxPoints,
  })).sort((a,b) => b.rate - a.rate);
  const scale = Math.round(1 / bonusAllocationStep(book, id));
  const cents = Math.round((book.questions.find(q => q.id === id)?.maxPoints ?? 0) * scale);
  const count = complete.length ? Math.min(2, ranked.length) : ranked.length;
  return new Map(ranked.map((q,i) => [q.id, i >= count ? 0 :
    (Math.floor(cents / count) + Number(i < cents % count)) / scale]));
}

export function addBonus(book: Notebook, id: string, shares: ReadonlyMap<string, number>, capped = book.bonus?.capped ?? true): Notebook {
  const source = book.questions.find(q => q.id === id);
  const recipients = eligible(book, id);
  const changes = new Map<string, number>();
  for (const [key, value] of shares) {
    const question = recipients.find(q => q.id === key);
    if (!question || !Number.isFinite(value) || value < 0 || normalizeGradeScore(value) !== value)
      throw new Error('Indiquez des ajouts positifs ou nuls avec trois décimales au plus.');
    if (value) changes.set(key, sumGradeScores([question.maxPoints, value]));
  }
  if (!source || isBonus(book, id) || !source.maxPoints || sumGradeScores([...shares.values()]) !== source.maxPoints)
    throw new Error('Répartissez exactement les points de la question.');
  const next = reweightNotebook({ ...book, bonus: undefined }, changes);
  const step = { id, before: book.questions.map(q => q.maxPoints) };
  return { ...next, bonus: { capped, steps: [...(book.bonus?.steps ?? []), step] } };
}

export function undoBonus(book: Notebook): Notebook {
  const step = book.bonus?.steps.at(-1);
  if (!step || !book.bonus) return book;
  const steps = book.bonus.steps.slice(0,-1);
  const changes = new Map(book.questions.flatMap((q,i) => q.maxPoints === step.before[i] ? [] : [[q.id, step.before[i]] as const]));
  const next = reweightNotebook({ ...book, bonus: undefined }, changes);
  return { ...next, bonus: steps.length ? { ...book.bonus, steps } : undefined };
}

export function setBonusCap(book: Notebook, capped: boolean): Notebook {
  if (!book.bonus || book.bonus.capped === capped) return book;
  const revision = book.revision + 1;
  return { ...book, revision, scaleRevision: revision, bonus: { ...book.bonus, capped } };
}

export function bonusPdfSummary(book: Notebook, copy: Notebook['copies'][number]) {
  if ((!book.bonus && book.individualBonusMax === undefined) || !book.questions.every(q => Object.hasOwn(copy.points,q.id))) return;
  const maximum = sumGradeScores(book.bonus?.steps[0].before ?? book.questions.map(q => q.maxPoints));
  const raw = sumGradeScores(Object.values(copy.points));
  const bonus = individualBonusPoints(copy);
  const score = totalWithIndividualBonus(raw, bonus, maximum, book.bonus?.capped ?? false);
  const fmt = new Intl.NumberFormat('fr-FR').format;
  const detail = book.questions.map((q,i) =>
    (isBonus(book,q.id) ? 'Bonus · ' : '') + (q.numero ?? i+1) + '. ' + q.label +
    ' : ' + fmt(copy.points[q.id]) + ' / ' + fmt(q.maxPoints));
  if (book.individualBonusMax !== undefined) detail.push(individualBonusLabel + ' : ' + fmt(bonus) + ' / ' + fmt(book.individualBonusMax));
  if (score < sumGradeScores([raw, bonus])) detail.push(score === maximum
    ? 'Total de ' + fmt(sumGradeScores([raw, bonus])) + ' points plafonné à ' + fmt(maximum) + '.'
    : 'Total avant plafonnement : ' + fmt(sumGradeScores([raw, bonus])) + ' points ; note retenue : ' + fmt(score) + '.');
  detail.push('Le tableau suivant présente la correction initiale avant ajustement du barème.');
  return { score, maximum, bonusSummary: detail.join('\n') };
}
