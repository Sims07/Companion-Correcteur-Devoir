import { individualBonusPoints, totalWithIndividualBonus } from './individualBonus.ts';
import { sumGradeScores } from '../../shared/domain/scorePrecision.ts';
import type { Notebook } from './voiceNotebook.ts';

export interface NotebookAverageObservation {
  revision: number;
  completed: number;
  total: number;
  max?: number;
  scaleRevision?: number;
  available?: number;
}

export const notebookHistoryLimit = 200;

export function readNotebookResults(notebook: Notebook) {
  const max = sumGradeScores(notebook.bonus?.steps[0].before ?? notebook.questions.map(question => question.maxPoints));
  const rows = notebook.copies.map(copy => {
    const scores = notebook.questions.flatMap(question =>
      Object.hasOwn(copy.points, question.id) ? [copy.points[question.id]] : []);
    const complete = scores.length === notebook.questions.length;
    return { id: copy.id, label: copy.label, answered: scores.length, total: complete ? totalWithIndividualBonus(sumGradeScores(scores), notebook.individualBonusMax === undefined ? 0 : individualBonusPoints(copy), max, notebook.bonus?.capped ?? false) : null };
  });
  const scores = rows.flatMap(row => row.total === null ? [] : [row.total]);
  const total = sumGradeScores(scores);
  const average = scores.length ? total / scores.length : null;
  const deviation = average === null ? null : Math.sqrt(
    scores.reduce((sum, score) => sum + (score - average) ** 2, 0) / scores.length);
  return { max, rows, completed: scores.length, total, average, deviation };
}

/** Equal intervals of the rubric, not quartiles of the class. Upper bounds are exclusive except for the maximum. */
export function readNotebookDistribution({ max, rows }: Pick<ReturnType<typeof readNotebookResults>, 'max' | 'rows'>) {
  const maxThousandths = Math.round(max * 1000);
  if (maxThousandths <= 0) return [];
  const bands = Array.from({ length: 4 }, (_, index) => ({
    from: index * maxThousandths / 4000,
    to: (index + 1) * maxThousandths / 4000,
    includesUpperBound: index === 3,
    count: 0,
  }));
  for (const { total } of rows) {
    if (total === null) continue;
    const index = Math.min(3, Math.floor(Math.round(total * 1000) * 4 / maxThousandths));
    bands[index].count += 1;
  }
  bands[3].to = Math.max(max, ...rows.map(row => row.total ?? 0));
  return bands;
}

/** Quartiles at the nearest rank; the median averages the two central values for even counts. */
export function readNotebookBoxPlot({ max, rows }: Pick<ReturnType<typeof readNotebookResults>, 'max' | 'rows'>) {
  const scores = rows.flatMap(({ total }) => total === null ? [] : [total]).sort((a, b) => a - b);
  const count = scores.length;
  if (max <= 0 || count < 2) return null;
  const middle = Math.floor(count / 2);
  return {
    minimum: scores[0],
    lowerQuartile: scores[Math.ceil(count / 4) - 1],
    median: count % 2 ? scores[middle] : (scores[middle - 1] + scores[middle]) / 2,
    upperQuartile: scores[Math.ceil(3 * count / 4) - 1],
    maximum: scores[count - 1],
  };
}

function observe(notebook: Notebook): NotebookAverageObservation {
  const { completed, total, max } = readNotebookResults(notebook);
  const { scaleRevision } = notebook;
  return { revision: notebook.revision, completed, total, ...(!notebook.bonus || notebook.bonus.capped ? {} : { available: sumGradeScores(notebook.questions.map(q => q.maxPoints)) }), ...(scaleRevision === undefined ? {} : { max, scaleRevision }) };
}

export function readNotebookProgress(notebook: Notebook): NotebookAverageObservation[] {
  const matching = notebook.averageHistory?.filter(entry => entry.scaleRevision === notebook.scaleRevision);
  return matching?.length ? matching
    : readNotebookResults(notebook).completed > 0 ? [observe(notebook)] : [];
}

export function readPreviousNotebookProgress(notebook: Notebook): NotebookAverageObservation[] {
  return notebook.averageHistory?.filter(entry => entry.scaleRevision !== notebook.scaleRevision) ?? [];
}

/** Record actual saves, not speech, drafts or unconfirmed proposals. */
export function withNotebookProgress(before: Notebook | null, next: Notebook): Notebook {
  if (!before) return next;
  const { completed, total } = observe(before);
  const entry = observe(next);
  const prior = before.averageHistory ?? readNotebookProgress(before);
  if (before.scaleRevision !== next.scaleRevision) {
    const oldMax = readNotebookResults(before).max;
    return { ...next, averageHistory: [...prior.map(observation =>
      observation.max === undefined ? { ...observation, max: oldMax } : observation), entry].slice(-notebookHistoryLimit) };
  }
  if (entry.completed === completed && entry.total === total) {
    return before.averageHistory ? { ...next, averageHistory: before.averageHistory } : next;
  }
  return { ...next, averageHistory: [...prior, entry].slice(-notebookHistoryLimit) };
}

export function parseNotebookProgress(raw: unknown, revision: number, max: number, scaleRevision?: number, availableMax = max): NotebookAverageObservation[] | undefined {
  if (!Array.isArray(raw) || !raw.length || raw.length > notebookHistoryLimit) return undefined;
  const observations: NotebookAverageObservation[] = [];
  for (const value of raw) {
    if (!value || typeof value !== 'object') return undefined;
    const { revision: at, completed, total, available, max: observationMax, scaleRevision: epoch } = value as Partial<NotebookAverageObservation>;
    const denominator = observationMax ?? max;
    if (typeof at !== 'number' || !Number.isSafeInteger(at) || at < 0 || at > revision ||
        (observations.at(-1)?.revision ?? -1) >= at ||
        typeof completed !== 'number' || !Number.isSafeInteger(completed) || completed < 0 || completed > 100 ||
        !Number.isFinite(denominator) || denominator < 0 || denominator > 1000000 ||
        (epoch !== undefined && (scaleRevision === undefined || !Number.isSafeInteger(epoch) ||
          epoch < 1 || epoch > scaleRevision || epoch > at || observationMax === undefined)) ||
        (epoch === scaleRevision && denominator !== max) ||
        (scaleRevision !== undefined && (at >= scaleRevision) !== (epoch === scaleRevision)) ||
        (scaleRevision !== undefined && observationMax === undefined) ||
        (available !== undefined && (epoch === undefined || !Number.isFinite(available) || available < denominator ||
          available > 1000000 || (epoch === scaleRevision && available !== availableMax))) ||
        typeof total !== 'number' || !Number.isFinite(total) || total < 0 || total > completed * (available ?? denominator) + 1e-8) return undefined;
    observations.push({ revision: at, completed, total, ...(available !== undefined && { available }), ...(observationMax !== undefined && { max: observationMax }),
      ...(epoch !== undefined && { scaleRevision: epoch }) });
  }
  return observations;
}

/** Average share of available points, on the same completed copies as the class average. */
export function questionSuccessRates(notebook: Notebook) {
  const completed = notebook.copies.filter(copy =>
    notebook.questions.every(question => Object.hasOwn(copy.points, question.id)));
  return notebook.questions.map(({ id, label, maxPoints }) => ({
    id, label,
    percent: completed.length && maxPoints > 0
      ? Math.round(100 * completed.reduce((sum, copy) => sum + copy.points[id], 0) / completed.length / maxPoints)
      : null,
  }));
}
