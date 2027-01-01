import { validIndividualBonus } from './individualBonus.ts';
import { notebookVoiceReference } from './notebookVoiceReference.ts';
import { normalizeGradeScore, sumGradeScores } from '../../shared/domain/scorePrecision.ts';
import { NotebookDictationError, notebookClarificationError } from './voiceNotebookFeedback.ts';
import { parseScaleJustificationSummary, parseScaleJustifications, type ScaleJustification, type ScaleJustificationSummary } from './scaleJustification.ts';
import { parseNotebookProgress, type NotebookAverageObservation } from './voiceNotebookResults.ts';

export interface NotebookQuestion {
  pointsPending?: boolean;
  numero?: string;
  id: string;
  label: string;
  maxPoints: number;
  parent?: { id: string; label: string; numero?: string };
  subcriterionId?: string;
}
type ScoreAnchor = { points: number; maxPoints: number };
export interface NotebookCopy {
  id: string;
  label: string;
  points: Record<string, number>;
  individualBonusPoints?: number;
  scoreAnchors?: Record<string, ScoreAnchor>;
  archivedCorrection?: { rootId: string; id: string; manualQuestions: string[] };
}
export interface Notebook {
  individualBonusEnabled?: true;
  bonus?: import('./notebookBonus.ts').Bonus;
  assignmentId: string;
  questions: NotebookQuestion[];
  copies: NotebookCopy[];
  activeCopyId: string | null;
  revision: number;
  averageHistory?: NotebookAverageObservation[];
  sourceQuestions?: NotebookQuestion[];
  scaleRevision?: number;
  scaleJustifications?: ScaleJustification[];
  scaleJustificationSummary?: ScaleJustificationSummary;
  hiddenCorrectionRoots?: string[];
}

const object = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const boundedText = (value: unknown, maximum: number): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= maximum;
const finiteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const displayPoints = (points: number) => `${String(points).replace('.', ',')} ${points > 1 ? 'points' : 'point'}`;

export function describeNotebookOverflow(points: number, question: NotebookQuestion): string {
  return `« ${question.label} » : ${displayPoints(points)} hors barème (maximum : ${displayPoints(question.maxPoints)}).`;
}

export class NotebookScoreAboveMaximumError extends NotebookDictationError {
  readonly description: string;

  constructor(points: number, readonly question: NotebookQuestion) {
    const description = describeNotebookOverflow(points, question);
    super(`${description} Aucune note modifiée.`);
    this.description = description;
    this.name = 'NotebookScoreAboveMaximumError';
  }
}

export type NotebookOverflow = {
  copyId: string;
  copyLabel: string;
  questionId: string;
  maxPoints: number;
  description: string;
};

function validScore(points: unknown, question: NotebookQuestion): points is number {
  return finiteNumber(points) && points >= 0 && points <= question.maxPoints
    && Math.abs(normalizeGradeScore(points) - points) < 1e-8;
}

export function notebookQuestionNumberIssues(questions: readonly NotebookQuestion[]) {
  const numbers = questions.map((question, index) => question.numero ?? String(index + 1));
  const occurrences = new Map<string, number>();
  for (const number of numbers) occurrences.set(number, (occurrences.get(number) ?? 0) + 1);
  return questions.flatMap((question, index) => {
    const number = numbers[index];
    const reason = typeof number !== 'string' || !/^[1-9]\d{0,2}(?:\.\d{1,3}){0,3}[a-z]?$/.test(number) ? 'format'
      : (occurrences.get(number) ?? 0) > 1 ? 'duplicate' : null;
    return reason ? [{ id: question.id, label: question.label, number, reason }] : [];
  });
}

export function validQuestionNumbers(questions: readonly NotebookQuestion[]): boolean {
  return notebookQuestionNumberIssues(questions).length === 0;
}

export function validNotebookQuestions(questions: readonly NotebookQuestion[]): boolean {
  return questions.length > 0 && questions.length <= 100 && validQuestionNumbers(questions) &&
    new Set(questions.map(({ id }) => id)).size === questions.length &&
    questions.every(q => !q.pointsPending && boundedText(q.id, 240) && boundedText(q.label, 320) &&
      finiteNumber(q.maxPoints) && q.maxPoints >= 0 && q.maxPoints <= 10000 &&
      (q.parent === undefined ? q.subcriterionId === undefined : object(q.parent) &&
        boundedText(q.parent.id, 240) && boundedText(q.parent.label, 320) && (q.parent.numero === undefined || boundedText(q.parent.numero, 15)) &&
        boundedText(q.subcriterionId, 240)));
}

function sameNotebookQuestion(a: NotebookQuestion, b: NotebookQuestion | undefined): boolean {
  return a.id === b?.id && a.numero === b.numero && a.label === b.label &&
    a.subcriterionId === b.subcriterionId && a.parent?.id === b.parent?.id &&
    a.parent?.label === b.parent?.label && a.parent?.numero === b.parent?.numero;
}

export function createNotebook(assignmentId: string, questions: NotebookQuestion[]): Notebook {
  if (!boundedText(assignmentId, 240) || !validNotebookQuestions(questions)) {
    throw new Error('Ce barème ne peut pas être utilisé dans le Carnet pilote.');
  }
  return { assignmentId, questions: questions.map(q => ({ ...q })), copies: [], activeCopyId: null, revision: 0 };
}

export function addNotebookCopy(notebook: Notebook, id: string, label: string): Notebook {
  const clean = label.trim();
  if (!boundedText(clean, 120) || !boundedText(id, 240)) throw new Error('Indiquez un nom de copie.');
  if (notebook.copies.length >= 100) throw new Error('Le Carnet pilote accepte 100 copies par devoir.');
  if (notebook.copies.some(copy => copy.id === id || copy.label.localeCompare(clean, 'fr', { sensitivity: 'base' }) === 0)) {
    throw new Error('Cette copie existe déjà. Ajoutez un nom distinct si deux élèves ont le même prénom.');
  }
  return { ...notebook, copies: [...notebook.copies, { id, label: clean, points: {} }], activeCopyId: id, revision: notebook.revision + 1 };
}

export function renameNotebookCopy(notebook: Notebook, id: string, label: string): Notebook {
  const clean = label.trim();
  if (!boundedText(clean, 120)) throw new Error('Indiquez un nom de copie de 120 caractères maximum.');
  const copy = notebook.copies.find(item => item.id === id);
  if (!copy) throw new Error('Cette copie ne figure pas dans le Carnet.');
  if (copy.label === clean) return notebook;
  if (notebook.copies.some(item => item.id !== id && item.label.localeCompare(clean, 'fr', { sensitivity: 'base' }) === 0)) {
    throw new Error('Ce nom est déjà utilisé. Indiquez un nom distinct pour éviter de confondre les copies.');
  }
  return {
    ...notebook,
    copies: notebook.copies.map(item => item.id === id ? { ...item, label: clean } : item),
    revision: notebook.revision + 1,
  };
}

export function removeNotebookCopy(notebook: Notebook, id: string): Notebook {
  const index = notebook.copies.findIndex(copy => copy.id === id);
  if (index < 0) throw new Error('Cette copie ne figure pas dans le Carnet.');
  const copies = notebook.copies.filter(copy => copy.id !== id);
  const activeCopyId = id === notebook.activeCopyId
    ? (copies[index] ?? copies[index - 1])?.id ?? null
    : notebook.activeCopyId;
  const rootId = notebook.copies[index].archivedCorrection?.rootId;
  return { ...notebook, copies, activeCopyId, revision: notebook.revision + 1,
    ...(notebook.scaleJustifications ? { scaleJustifications: notebook.scaleJustifications.map(snapshot => ({ ...snapshot, copies: snapshot.copies.filter(copy => copy.id !== id) })) } : {}),
    ...(notebook.scaleJustificationSummary ? { scaleJustificationSummary: {
      ...notebook.scaleJustificationSummary, snapshot: { ...notebook.scaleJustificationSummary.snapshot,
        copies: notebook.scaleJustificationSummary.snapshot.copies.filter(copy => copy.id !== id) },
    } } : {}),
    ...(rootId ? { hiddenCorrectionRoots: [...new Set([...(notebook.hiddenCorrectionRoots ?? []), rootId])] } : {}) };
}

export function selectNotebookCopy(notebook: Notebook, id: string): Notebook {
  if (!notebook.copies.some(copy => copy.id === id)) throw new Error('Cette copie ne figure pas dans le Carnet.');
  return id === notebook.activeCopyId ? notebook : { ...notebook, activeCopyId: id, revision: notebook.revision + 1 };
}

export function notebookTotal(copy: NotebookCopy): number {
  return sumGradeScores(Object.values(copy.points));
}

/** Validate against detached copies. Only the dictation planner can collect identified overflows. */
export function applyNotebookCommands(notebook: Notebook, input: unknown, collectOverflow?: (item: NotebookOverflow) => void): Notebook {
  if (!object(input) || typeof input.needsClarification !== 'boolean' || !Array.isArray(input.commands) ||
    input.commands.length > 60) throw new NotebookDictationError('Le modèle n’a pas rendu des commandes lisibles.');
  if (input.needsClarification || !input.commands.length || input.clarificationReason != null) {
    throw notebookClarificationError(input.clarificationReason);
  }
  const copies = notebook.copies.map(copy => ({
    ...copy, points: { ...copy.points }, ...(copy.scoreAnchors && { scoreAnchors: { ...copy.scoreAnchors } }),
  }));
  const byCopy = new Map(copies.map(copy => [copy.id, copy]));
  const questions = new Map(notebook.questions.map(question => [question.id, question]));
  let activeCopyId = notebook.activeCopyId;

  for (const command of input.commands) {
    if (!object(command) || typeof command.copyId !== 'string') throw new NotebookDictationError('Commande de dictée invalide.');
    const copy = byCopy.get(command.copyId);
    if (!copy) throw new NotebookDictationError('Une copie proposée ne figure pas dans le Carnet.');
    switch (command.type) {
      case 'open':
        activeCopyId = copy.id;
        break;
      case 'score':
      case 'clear': {
        if (copy.id !== activeCopyId) throw new NotebookDictationError('La copie doit être ouverte avant de modifier sa note.');
        const question = typeof command.questionId === 'string' ? questions.get(command.questionId) : undefined;
        if (!question) throw new NotebookDictationError('Une question proposée ne figure pas dans le barème.');
        const markManual = () => {
          if (copy.archivedCorrection && !copy.archivedCorrection.manualQuestions.includes(question.id)) {
            copy.archivedCorrection = { ...copy.archivedCorrection, manualQuestions: [...copy.archivedCorrection.manualQuestions, question.id] };
          }
        };
        if (command.type === 'clear') {
          markManual();
          delete copy.points[question.id];
          if (copy.scoreAnchors) delete copy.scoreAnchors[question.id];
          break;
        }
        if (finiteNumber(command.points) && command.points > question.maxPoints) {
          if (!collectOverflow) throw new NotebookScoreAboveMaximumError(command.points, question);
          collectOverflow({ copyId: copy.id, copyLabel: copy.label, questionId: question.id, maxPoints: question.maxPoints,
            description: describeNotebookOverflow(command.points, question) });
          break;
        }
        if (!validScore(command.points, question)) {
          throw new NotebookDictationError(`Note invalide pour « ${question.label} » (max. ${question.maxPoints} points, trois décimales).`);
        }
        if (copy.scoreAnchors && copy.points[question.id] !== command.points) delete copy.scoreAnchors[question.id];
        markManual();
        Object.defineProperty(copy.points, question.id, {
          value: normalizeGradeScore(command.points), enumerable: true, writable: true, configurable: true,
        });
        break;
      }
      default:
        throw new NotebookDictationError('Commande de dictée non reconnue.');
    }
  }
  return { ...notebook, copies, activeCopyId, revision: notebook.revision + 1 };
}

/** Local changes must not mask later edits to the assignment’s original rubric. */
export function matchesNotebookSource(notebook: Notebook, questions: readonly NotebookQuestion[]): boolean {
  const source = notebook.sourceQuestions ?? notebook.questions;
  return questions.length === source.length && questions.every((question, index) =>
    sameNotebookQuestion(question, source[index]) &&
    question.maxPoints === source[index]?.maxPoints);
}

export function rescale(anchor: ScoreAnchor, newMax: number): number {
  if (anchor.points === anchor.maxPoints) return newMax;
  const value = anchor.points * newMax / anchor.maxPoints;
  // Retain the historic precision of existing cent-grade ratios, including on subsequent increases.
  const usesThousandths = [anchor.points, anchor.maxPoints].some(n => Math.round(n * 100) / 100 !== n);
  const rounded = usesThousandths ? normalizeGradeScore(value) :
    Math.round((value + Number.EPSILON * Math.max(1, value)) * 100) / 100;
  return Math.min(newMax, rounded);
}

/** Applies customization to this notebook only, as one revision, using the last awarded ratio. */
export function reweightNotebook(notebook: Notebook, maximums: ReadonlyMap<string, number>): Notebook {
  const known = new Set(notebook.questions.map(question => question.id));
  const balanced = sumGradeScores(notebook.questions.map(q => q.maxPoints)) ===
    sumGradeScores(notebook.questions.map(q => maximums.get(q.id) ?? q.maxPoints));
  for (const [id, value] of maximums) {
    if (!known.has(id) || !finiteNumber(value) || value < 0 || (value === 0 && !balanced) || value > 10000 || normalizeGradeScore(value) !== value) {
      throw new Error('Indiquez un maximum positif par question, avec trois décimales au plus.');
    }
  }
  if (notebook.bonus && (!balanced || notebook.bonus.steps.some(({ id }) =>
    maximums.has(id) && maximums.get(id) !== notebook.questions.find(q => q.id === id)?.maxPoints))) {
    throw new Error('Conservez le total du devoir et les points bonus.');
  }
  const changed = notebook.questions.filter(question => maximums.has(question.id) && maximums.get(question.id) !== question.maxPoints);
  if (!changed.length) return notebook;
  const revision = notebook.revision + 1;
  return {
    ...notebook,
    sourceQuestions: notebook.sourceQuestions ?? notebook.questions.map(question => ({ ...question })),
    revision,
    scaleRevision: revision,
    questions: notebook.questions.map(question =>
      maximums.has(question.id) ? { ...question, maxPoints: maximums.get(question.id)! } : question),
    copies: notebook.copies.map(copy => {
      const points = { ...copy.points };
      const scoreAnchors = { ...copy.scoreAnchors };
      for (const { id, maxPoints } of changed) {
        if (!Object.hasOwn(points, id)) continue;
        const newMax = maximums.get(id)!;
        const anchor = Object.hasOwn(scoreAnchors, id) ? scoreAnchors[id] :
          maxPoints > 0 ? { points: points[id], maxPoints } : { points: 0, maxPoints: newMax };
        Object.defineProperty(scoreAnchors, id, { value: anchor, enumerable: true, configurable: true, writable: true });
        points[id] = rescale(anchor, newMax);
      }
      return { ...copy, points, ...(Object.keys(scoreAnchors).length ? { scoreAnchors } : {}) };
    }),
  };
}

/** No images, model corrections, full rubric text or existing grades are sent. */
export function notebookPrompt(notebook: Notebook, text: string): string {
  return JSON.stringify({
    copieActive: notebook.activeCopyId,
    copies: notebook.copies.map(({ id, label }) => ({ id, label })),
    questions: notebook.questions.map((question, index) => ({ ...question, ordre: index + 1, ligneVocale: notebookVoiceReference(index) })),
    dictee: text,
  });
}

export function parseStoredNotebook(raw: unknown, assignmentId: string): Notebook {
  if (!object(raw) || raw.assignmentId !== assignmentId || !Array.isArray(raw.questions) ||
    !raw.questions.every(q => object(q) && typeof q.id === 'string' && typeof q.label === 'string' && finiteNumber(q.maxPoints)) ||
    !Array.isArray(raw.copies) || raw.copies.length > 100 ||
    !finiteNumber(raw.revision) || !Number.isSafeInteger(raw.revision) || raw.revision < 0) {
    throw new Error('Le Carnet enregistré ne peut pas être lu.');
  }
  const notebook = createNotebook(assignmentId, raw.questions.map(({ id, label, maxPoints, numero, parent, subcriterionId }) => ({ id, label, maxPoints, ...(numero !== undefined ? { numero } : {}), ...(parent !== undefined ? { parent, subcriterionId } : {}) })));
  const scaleRevision = raw.scaleRevision;
  if (scaleRevision !== undefined &&
      (!finiteNumber(scaleRevision) || !Number.isSafeInteger(scaleRevision) || scaleRevision < 1 || scaleRevision > raw.revision)) {
    throw new Error('La version du barème du Carnet est invalide.');
  }
  let sourceQuestions: NotebookQuestion[] | undefined;
  if (raw.sourceQuestions !== undefined) {
    if (!Array.isArray(raw.sourceQuestions) || !raw.sourceQuestions.every(q =>
      object(q) && typeof q.id === 'string' && typeof q.label === 'string' && finiteNumber(q.maxPoints))) {
      throw new Error('Le barème initial du Carnet est illisible.');
    }
    sourceQuestions = createNotebook(assignmentId, raw.sourceQuestions.map(({ id, label, maxPoints, numero, parent, subcriterionId }) => ({ id, label, maxPoints, ...(numero !== undefined ? { numero } : {}), ...(parent !== undefined ? { parent, subcriterionId } : {}) }))).questions;
    if (sourceQuestions.length !== notebook.questions.length || sourceQuestions.some((q, i) =>
      !sameNotebookQuestion(q, notebook.questions[i])) || scaleRevision === undefined) {
      throw new Error('Le barème initial ne correspond plus au Carnet.');
    }
  } else if (scaleRevision !== undefined) {
    throw new Error('Le barème initial manque dans le Carnet.');
  }
  // Version 0.5.3985 stored a configurable maximum. Keep the feature and every score,
  // but no longer apply that maximum to future input.
  const legacyBonusMax = raw.individualBonusMax;
  if (raw.individualBonusEnabled !== undefined && raw.individualBonusEnabled !== true) throw new Error('Le bonus individuel est invalide.');
  if (legacyBonusMax !== undefined && (!validIndividualBonus(legacyBonusMax, 10000) || legacyBonusMax === 0)) throw new Error('Le maximum historique du bonus individuel est invalide.');
  if (raw.individualBonusEnabled === true || legacyBonusMax !== undefined) notebook.individualBonusEnabled = true;
  const ids = new Set<string>();
  const questions = new Map(notebook.questions.map(q => [q.id, q]));
  const copies: NotebookCopy[] = raw.copies.map(copy => {
    if (!object(copy) || !boundedText(copy.id, 240) || !boundedText(copy.label, 120) ||
      !object(copy.points) || ids.has(copy.id)) throw new Error('Une copie enregistrée dans le Carnet est invalide.');
    ids.add(copy.id);
    const points = Object.entries(copy.points).map(([id, value]) => {
      const question = questions.get(id);
      if (!question || !validScore(value, question)) throw new Error('Une note enregistrée dans le Carnet est invalide.');
      return [id, value] as const;
    });
    const scores = Object.fromEntries(points);
    let scoreAnchors: NotebookCopy['scoreAnchors'];
    if (copy.scoreAnchors !== undefined) {
      if (!object(copy.scoreAnchors) || scaleRevision === undefined) throw new Error('Une proportion de note est illisible.');
      scoreAnchors = Object.fromEntries(Object.entries(copy.scoreAnchors).map(([id, value]) => {
        const question = questions.get(id);
        if (!question || !Object.hasOwn(scores, id) || !object(value) ||
            !finiteNumber(value.maxPoints) || value.maxPoints <= 0 || value.maxPoints > 10000 ||
            !finiteNumber(value.points) || value.points < 0 || value.points > value.maxPoints ||
            normalizeGradeScore(value.points) !== value.points ||
            (rescale({ points: value.points, maxPoints: value.maxPoints }, question.maxPoints) !== scores[id] &&
              // Before the precision upgrade, anchored grades were stored to two decimal places.
              (Math.round(value.points * 100) / 100 !== value.points ||
                Math.min(question.maxPoints, Math.round((value.points * question.maxPoints / value.maxPoints +
                  Number.EPSILON * Math.max(1, value.points * question.maxPoints / value.maxPoints)) * 100) / 100) !== scores[id]))) {
          throw new Error('Une proportion de note enregistrée est invalide.');
        }
        return [id, { points: value.points, maxPoints: value.maxPoints }];
      }));
    }
    const origin = copy.archivedCorrection;
    let archivedCorrection: NotebookCopy['archivedCorrection'];
    if (origin !== undefined) {
      if (!object(origin) || !boundedText(origin.id, 240) || !boundedText(origin.rootId, 240)
        || !Array.isArray(origin.manualQuestions) || !origin.manualQuestions.every(id => typeof id === 'string' && questions.has(id))) {
        throw new Error('Le lien vers une correction archivée est illisible.');
      }
      archivedCorrection = { id: origin.id, rootId: origin.rootId, manualQuestions: [...new Set<string>(origin.manualQuestions)] };
    }
    const individualBonusPoints = copy.individualBonusPoints;
    if (individualBonusPoints !== undefined && (!notebook.individualBonusEnabled || !validIndividualBonus(individualBonusPoints))) {
      throw new Error('Un bonus individuel enregistré est invalide.');
    }
    return { id: copy.id, label: copy.label, points: scores,
      ...(individualBonusPoints !== undefined ? { individualBonusPoints } : {}),
      ...(archivedCorrection ? { archivedCorrection } : {}),
      ...(scoreAnchors && Object.keys(scoreAnchors).length ? { scoreAnchors } : {}) };
  });
  const active = raw.activeCopyId;
  if (active !== null && (typeof active !== 'string' || !ids.has(active))) throw new Error('La copie active du Carnet est introuvable.');
  if (raw.bonus !== undefined) {
    const bonus = raw.bonus;
    const invalid = new Error('La répartition des bonus est invalide.');
    if (!scaleRevision || !object(bonus) || typeof bonus.capped !== 'boolean' || !Array.isArray(bonus.steps) ||
        !bonus.steps.length || bonus.steps.length >= notebook.questions.length) throw invalid;
    const used = new Set<string>();
    const steps = bonus.steps.map(step => {
      if (!object(step) || typeof step.id !== 'string' || used.has(step.id) || !questions.get(step.id)?.maxPoints ||
          !Array.isArray(step.before) || step.before.length !== questions.size ||
          !step.before.every(v => finiteNumber(v) && v >= 0 && v <= 10000 && normalizeGradeScore(v) === v)) throw invalid;
      used.add(step.id);
      return { id: step.id, before: [...step.before] as number[] };
    });
    let total = sumGradeScores(steps[0].before);
    const frozen = new Set<string>();
    for (const step of steps) {
      frozen.add(step.id);
      if (sumGradeScores(step.before) !== total || notebook.questions.some((q,i) =>
          frozen.has(q.id) && step.before[i] !== q.maxPoints)) throw invalid;
      total = sumGradeScores([total, questions.get(step.id)!.maxPoints]);
    }
    if (!sumGradeScores(steps[0].before) || total !== sumGradeScores(notebook.questions.map(q => q.maxPoints))) throw invalid;
    notebook.bonus = { capped: bonus.capped, steps };
  }
  const averageHistory = parseNotebookProgress(raw.averageHistory, raw.revision, sumGradeScores(notebook.bonus?.steps[0].before ?? notebook.questions.map(q => q.maxPoints)), scaleRevision, sumGradeScores(notebook.questions.map(q => q.maxPoints)));
  const hidden = raw.hiddenCorrectionRoots;
  if (hidden !== undefined && (!Array.isArray(hidden) || !hidden.every(id => boundedText(id, 240)))) {
    throw new Error('La liste des corrections retirées est illisible.');
  }
  const scaleJustifications = parseScaleJustifications(raw.scaleJustifications, ids);
  const scaleJustificationSummary = parseScaleJustificationSummary(raw.scaleJustificationSummary, ids);
  return { ...notebook, copies, activeCopyId: active, ...(scaleJustificationSummary ? { scaleJustificationSummary } : {}), ...(scaleJustifications ? { scaleJustifications } : {}), ...(hidden ? { hiddenCorrectionRoots: [...new Set(hidden)] } : {}), revision: raw.revision, ...(averageHistory ? { averageHistory } : {}),
    ...(sourceQuestions ? { sourceQuestions, scaleRevision } : {}) };
}
