import { addNotebookCopy, createNotebook, matchesNotebookSource, validNotebookQuestions, type Notebook, type NotebookCopy, type NotebookQuestion } from './voiceNotebook.ts';
import { withNotebookProgress } from './voiceNotebookResults.ts';
import type { RubricCriterion } from './rubric.ts';

export function notebookQuestions(criteria: readonly RubricCriterion[], previous?: Notebook | null): NotebookQuestion[] {
  const prior = previous?.sourceQuestions ?? previous?.questions ?? [];
  const keepRecordedScale = previous?.scaleRevision !== undefined ||
    previous?.copies.some(copy => Object.keys(copy.points).length > 0);
  const legacyFlat = keepRecordedScale && !prior.some(question => question.parent);
  const hasExpandedGroups = criteria.some(criterion => criterion.subcriteria?.length &&
    !(keepRecordedScale && prior.some(question => question.id === criterion.id && !question.parent)));
  return criteria.flatMap(({ id, title, maxPoints, questionNumber, pointsPending, subcriteria }, index) => {
    const flat = { id, label: title, maxPoints, ...(pointsPending ? { pointsPending } : {}),
      ...(questionNumber !== undefined ? { numero: questionNumber } : {}) };
    // Never invent how a previously recorded aggregate was distributed across its parts.
    if (!subcriteria?.length || (keepRecordedScale && prior.some(question => question.id === id && !question.parent))) return [flat];
    const parent = { id, label: title, ...(questionNumber !== undefined ? { numero: questionNumber } : {}) };
    return subcriteria.map((child, childIndex) => ({
      ...flat, id: JSON.stringify([id, child.id]), label: child.title, maxPoints: child.maxPoints,
      numero: child.questionNumber?.toLowerCase() ?? `${parent.numero ?? index + 1}.${childIndex + 1}`, parent, subcriterionId: child.id,
    }));
  }).map((q, index) => {
    // When grouped and simple questions coexist, use their rubric order rather than their leaf position.
    if (q.numero !== undefined || !hasExpandedGroups || legacyFlat) return q;
    const sourceIndex = criteria.findIndex(criterion => criterion.id === q.id);
    return { ...q, numero: String((sourceIndex < 0 ? index : sourceIndex) + 1) };
  });
}

/** A roster with no recorded marks can follow the draft rubric without reassigning scores. */
export function alignEmptyRoster(book: Notebook, questions: NotebookQuestion[]): Notebook {
  if (matchesNotebookSource(book, questions) || book.scaleRevision !== undefined ||
      book.copies.some(copy => Object.keys(copy.points).length)) return book;
  return { ...book, questions: createNotebook(book.assignmentId, questions).questions };
}

/** An appended question starts ungraded; all existing IDs, marks and local weights are retained. */
export function alignNotebookQuestions(book: Notebook, questions: NotebookQuestion[]): Notebook {
  const prior = book.sourceQuestions ?? book.questions;
  const appended = questions.slice(prior.length);
  if (!appended.length || !validNotebookQuestions(questions) || appended.some(q => q.parent)
    || !matchesNotebookSource(book, questions.slice(0, prior.length))) return alignEmptyRoster(book, questions);
  if (book.scaleRevision === undefined && !book.copies.some(copy => Object.keys(copy.points).length)) {
    return alignEmptyRoster(book, questions);
  }
  const revision = book.revision + 1;
  return withNotebookProgress(book, {
    ...book, questions: [...book.questions, ...appended],
    ...(book.bonus && { bonus: { ...book.bonus, steps: book.bonus.steps.map(step => ({
      ...step, before: [...step.before, ...appended.map(q => q.maxPoints)],
    })) } }),
    revision, scaleRevision: revision, sourceQuestions: questions,
  });
}

/** Store a pending extension and the first subsequent edit as one optimistic write. */
export function mergePendingNotebookExtension(before: Notebook | null, after: Notebook, expected: number | null): Notebook {
  if (expected === null || before?.revision !== expected + 1
    || before.scaleRevision !== before.revision || after.revision !== expected + 2) return after;
  const revision = expected + 1;
  const history = after.averageHistory;
  const last = history?.at(-1);
  return {
    ...after, revision, scaleRevision: revision,
    averageHistory: last && last.revision > expected ? [
      ...history!.filter(entry => entry.revision <= expected),
      { ...last, revision, scaleRevision: revision },
    ] : history,
  };
}

/** Reconcile by label only for ungraded entries. A graded entry cannot disappear or change identity. */
export function editRoster(book: Notebook, text: string, newId: () => string): Notebook {
  const names = text.split(/\r?\n/).map(name => name.trim()).filter(Boolean);
  if (names.length > 100) throw new Error('La liste est limitée à 100 copies.');
  const existing = new Map(book.copies.map(copy => [copy.label, copy]));
  const copies: NotebookCopy[] = [];
  for (const label of names) {
    const saved = existing.get(label);
    const added = addNotebookCopy({ ...book, copies }, saved?.id ?? newId(), label);
    copies.push(saved ?? added.copies[copies.length]);
  }
  if (book.copies.some(copy => (Object.keys(copy.points).length || copy.individualBonusPoints) && !copies.includes(copy))) {
    throw new Error('Une copie déjà notée ne peut pas être retirée ou renommée ici. Passez par le carnet.');
  }
  const activeCopyId = copies.some(copy => copy.id === book.activeCopyId) ? book.activeCopyId : copies[0]?.id ?? null;
  return { ...book, copies, activeCopyId, revision: book.revision + 1 };
}
