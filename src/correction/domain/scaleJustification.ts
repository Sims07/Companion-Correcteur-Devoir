import { individualBonusPoints, totalWithIndividualBonus, validIndividualBonus } from './individualBonus.ts';
import { sumGradeScores, normalizeGradeScore } from '../../shared/domain/scorePrecision.ts';
import { readNotebookResults } from './voiceNotebookResults.ts';
import type { Notebook } from './voiceNotebook.ts';

export const scaleJustificationLimit = 5;

type Scale = { maximum: number; capped: boolean; individualBonusEnabled?: true; individualBonusMax?: number };
type Question = { id: string; label: string; before: number; after: number; bonusBefore: boolean; bonusAfter: boolean };
type Copy = { id: string; before: (number | null)[]; after: (number | null)[]; individualBonusBefore?: number; individualBonusAfter?: number };
export type ScaleJustification = {
  date: string;
  before: Scale;
  after: Scale;
  questions: Question[];
  copies: Copy[];
};

export type ScaleJustificationSummary = { snapshot: ScaleJustification; initialKnown: boolean };

function combineScaleJustifications(initial: ScaleJustification, latest: ScaleJustification, initialKnown: boolean, copyIds: ReadonlySet<string>): ScaleJustificationSummary {
  const priorQuestions = new Map(initial.questions.map((q, index) => [q.id, { q, index }]));
  // A changed rubric structure cannot be represented as two comparable sets of marks.
  // Keep the new comparable interval, but do not claim that it starts at the original rubric.
  if (initial.questions.length !== latest.questions.length || latest.questions.some(q => !priorQuestions.has(q.id))) {
    return { snapshot: latest, initialKnown: false };
  }
  const before = new Map(initial.copies.map(c => [c.id, c]));
  const after = new Map(latest.copies.map(c => [c.id, c]));
  const ids = [...new Set([...before.keys(), ...after.keys()])].filter(id => copyIds.has(id));
  return {
    initialKnown,
    snapshot: {
      date: latest.date, before: initial.before, after: latest.after,
      questions: latest.questions.map(q => {
        const original = priorQuestions.get(q.id)!.q;
        return { ...q, before: original.before, bonusBefore: original.bonusBefore };
      }),
      copies: ids.map(id => ({
        id,
        before: latest.questions.map(q => before.get(id)?.before[priorQuestions.get(q.id)!.index] ?? null),
        after: latest.questions.map((_, i) => after.get(id)?.after[i] ?? null),
        ...(before.get(id)?.individualBonusBefore !== undefined ? { individualBonusBefore: before.get(id)!.individualBonusBefore } : {}),
        ...(after.get(id)?.individualBonusAfter !== undefined ? { individualBonusAfter: after.get(id)!.individualBonusAfter } : {}),
      })),
    },
  };
}

/** Older notebooks have only the last five steps. Use available evidence, never reconstruct lost marks. */
export function readScaleJustificationSummary(book: Notebook): ScaleJustificationSummary | undefined {
  if (book.scaleJustificationSummary) return book.scaleJustificationSummary;
  const history = book.scaleJustifications ?? [];
  if (!history.length) return undefined;
  const first = history[0], last = history[history.length - 1];
  const source = book.sourceQuestions ?? book.questions;
  const initialKnown = history.length < scaleJustificationLimit && !first.before.capped &&
    first.questions.length === source.length && first.questions.every(q =>
      !q.bonusBefore && source.some(original => original.id === q.id && original.maxPoints === q.before));
  return combineScaleJustifications(first, last, initialKnown, new Set(book.copies.map(c => c.id)));
}

const isBonus = (book: Notebook, id: string) => book.bonus?.steps.some(step => step.id === id) ?? false;
const scale = (book: Notebook): Scale => ({ maximum: readNotebookResults(book).max, capped: book.bonus?.capped ?? false, ...(book.individualBonusEnabled ? { individualBonusEnabled: true as const } : {}) });
export function scaleHasIndividualBonus(scale: Scale): boolean {
  return Boolean(scale.individualBonusEnabled || scale.individualBonusMax !== undefined);
}

/** Called only at the validated adjustment boundary, never by a simulation. */
export function recordScaleJustification(before: Notebook, after: Notebook, date: string): Notebook {
  if (before === after || before.scaleRevision === after.scaleRevision) return after;
  const previous = new Map(before.copies.map(copy => [copy.id, copy]));
  const snapshot: ScaleJustification = {
    date, before: scale(before), after: scale(after),
    questions: before.questions.map((q, index) => ({
      id: q.id, label: (q.numero ?? index + 1) + ' · ' + (q.parent ? q.parent.label + ' / ' : '') + q.label,
      before: q.maxPoints, after: after.questions[index].maxPoints,
      bonusBefore: isBonus(before, q.id), bonusAfter: isBonus(after, q.id),
    })),
    copies: after.copies.flatMap(copy => {
      const old = previous.get(copy.id);
      if (!old || !before.questions.some(q => Object.hasOwn(old.points, q.id))) return [];
      const points = (values: Record<string, number>) => before.questions.map(q => Object.hasOwn(values, q.id) ? values[q.id] : null);
      return [{ id: copy.id, before: points(old.points), after: points(copy.points),
        ...(before.individualBonusEnabled ? { individualBonusBefore: individualBonusPoints(old) } : {}),
        ...(after.individualBonusEnabled ? { individualBonusAfter: individualBonusPoints(copy) } : {}) }];
    }),
  };
  const previousSummary = readScaleJustificationSummary(before);
  const summary = previousSummary
    ? combineScaleJustifications(previousSummary.snapshot, snapshot, previousSummary.initialKnown, new Set(after.copies.map(c => c.id)))
    : { snapshot, initialKnown: before.scaleRevision === undefined };
  return { ...after, scaleJustificationSummary: summary, scaleJustifications: [...(before.scaleJustifications ?? []), snapshot].slice(-scaleJustificationLimit) };
}

export function justificationTotal(points: readonly (number | null)[], scale: Scale, bonus = 0) {
  if (points.some(point => point === null)) return null;
  const raw = sumGradeScores(points as number[]);
  return { raw: sumGradeScores([raw, bonus]), final: totalWithIndividualBonus(raw, bonus, scale.maximum, scale.capped) };
}

const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const amount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 &&
  normalizeGradeScore(value) === value;
const maximumValue = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 10000;
const text = (value: unknown, limit: number): value is string => typeof value === 'string' && value.length > 0 && value.length <= limit;

/** Validate persisted audit data independently from the current rubric. Never invent absent historic notes. */
export function parseScaleJustifications(raw: unknown, copyIds: ReadonlySet<string>): ScaleJustification[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || raw.length > scaleJustificationLimit) throw new Error('Historique des ajustements illisible.');
  const invalid = new Error('Justificatif du barème illisible.');
  return raw.map(item => {
    if (!object(item) || !text(item.date, 40) || !Number.isFinite(Date.parse(item.date)) ||
      !Array.isArray(item.questions) || !item.questions.length || item.questions.length > 100 ||
      !Array.isArray(item.copies) || item.copies.length > 100) throw invalid;
    const ids = new Set<string>();
    const questions: Question[] = item.questions.map(q => {
      if (!object(q) || !text(q.id, 240) || ids.has(q.id) || !text(q.label, 680) ||
        !maximumValue(q.before) || !maximumValue(q.after) ||
        typeof q.bonusBefore !== 'boolean' || typeof q.bonusAfter !== 'boolean') throw invalid;
      ids.add(q.id);
      return { id: q.id, label: q.label, before: q.before, after: q.after, bonusBefore: q.bonusBefore, bonusAfter: q.bonusAfter };
    });
    function parseScale(value: unknown, side: 'before' | 'after'): Scale {
      const maximum = sumGradeScores(questions.filter(q => !(side === 'before' ? q.bonusBefore : q.bonusAfter)).map(q => q[side]));
      if (!object(value) || value.maximum !== maximum || typeof value.capped !== 'boolean') throw invalid;
      const individualBonusMax = value.individualBonusMax;
      if (individualBonusMax !== undefined && (!validIndividualBonus(individualBonusMax, 10000) || !individualBonusMax)) throw invalid;
      if (value.individualBonusEnabled !== undefined && value.individualBonusEnabled !== true) throw invalid;
      return { maximum, capped: value.capped, ...(individualBonusMax !== undefined ? { individualBonusMax } : {}),
        ...(value.individualBonusEnabled === true ? { individualBonusEnabled: true as const } : {}) };
    }
    const before = parseScale(item.before, 'before'), after = parseScale(item.after, 'after');
    const seen = new Set<string>();
    const copies: Copy[] = item.copies.map(c => {
      if (!object(c) || !text(c.id, 240) || seen.has(c.id)) throw invalid;
      seen.add(c.id);
      function parsePoints(values: unknown, side: 'before' | 'after'): (number | null)[] {
        if (!Array.isArray(values) || values.length !== questions.length || !values.every((v, i) => v === null || (amount(v) && v <= questions[i][side]))) throw invalid;
        return [...values];
      }
      const individualBonusBefore = c.individualBonusBefore, individualBonusAfter = c.individualBonusAfter;
      if (individualBonusBefore !== undefined && (!scaleHasIndividualBonus(before) || !validIndividualBonus(individualBonusBefore, before.individualBonusMax))) throw invalid;
      if (individualBonusAfter !== undefined && (!scaleHasIndividualBonus(after) || !validIndividualBonus(individualBonusAfter, after.individualBonusMax))) throw invalid;
      return { id: c.id, before: parsePoints(c.before, 'before'), after: parsePoints(c.after, 'after'),
        ...(individualBonusBefore !== undefined ? { individualBonusBefore } : {}),
        ...(individualBonusAfter !== undefined ? { individualBonusAfter } : {}) };
    });
    return { date: item.date, before, after, questions,
      copies: copies.filter(c => copyIds.has(c.id)) };
  });
}

/** Keep the permanent original-to-final comparison within the same validated snapshot format. */
export function parseScaleJustificationSummary(raw: unknown, copyIds: ReadonlySet<string>): ScaleJustificationSummary | undefined {
  if (raw === undefined) return undefined;
  if (!object(raw) || typeof raw.initialKnown !== 'boolean') throw new Error('Synthèse du barème illisible.');
  const snapshot = parseScaleJustifications([raw.snapshot], copyIds)![0];
  return { snapshot, initialKnown: raw.initialKnown };
}
