import { sumGradeScores, normalizeGradeScore } from '../../shared/domain/scorePrecision.ts';
import { readNotebookResults } from './voiceNotebookResults.ts';
import type { Notebook } from './voiceNotebook.ts';

export const scaleJustificationLimit = 5;

type Scale = { maximum: number; capped: boolean };
type Question = { id: string; label: string; before: number; after: number; bonusBefore: boolean; bonusAfter: boolean };
type Copy = { id: string; before: (number | null)[]; after: (number | null)[] };
export type ScaleJustification = {
  date: string;
  before: Scale;
  after: Scale;
  questions: Question[];
  copies: Copy[];
};

const isBonus = (book: Notebook, id: string) => book.bonus?.steps.some(step => step.id === id) ?? false;
const scale = (book: Notebook): Scale => ({ maximum: readNotebookResults(book).max, capped: book.bonus?.capped ?? false });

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
      return [{ id: copy.id, before: points(old.points), after: points(copy.points) }];
    }),
  };
  return { ...after, scaleJustifications: [...(before.scaleJustifications ?? []), snapshot].slice(-scaleJustificationLimit) };
}

export function justificationTotal(points: readonly (number | null)[], scale: Scale) {
  if (points.some(point => point === null)) return null;
  const raw = sumGradeScores(points as number[]);
  return { raw, final: scale.capped ? Math.min(raw, scale.maximum) : raw };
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
      return { maximum, capped: value.capped };
    }
    const seen = new Set<string>();
    const copies: Copy[] = item.copies.map(c => {
      if (!object(c) || !text(c.id, 240) || seen.has(c.id)) throw invalid;
      seen.add(c.id);
      function parsePoints(values: unknown, side: 'before' | 'after'): (number | null)[] {
        if (!Array.isArray(values) || values.length !== questions.length || !values.every((v, i) => v === null || (amount(v) && v <= questions[i][side]))) throw invalid;
        return [...values];
      }
      return { id: c.id, before: parsePoints(c.before, 'before'), after: parsePoints(c.after, 'after') };
    });
    return { date: item.date, before: parseScale(item.before, 'before'), after: parseScale(item.after, 'after'), questions,
      copies: copies.filter(c => copyIds.has(c.id)) };
  });
}
