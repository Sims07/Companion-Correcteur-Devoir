import { addNotebookCopy, createNotebook, matchesNotebookSource, type Notebook, type NotebookCopy, type NotebookQuestion } from './voiceNotebook.ts';
import type { RubricCriterion } from './rubric.ts';

export function notebookQuestions(criteria: readonly RubricCriterion[]): NotebookQuestion[] {
  return criteria.map(({ id, title, maxPoints, questionNumber, pointsPending }) =>
    ({ id, label: title, maxPoints, ...(pointsPending ? { pointsPending } : {}), ...(questionNumber !== undefined ? { numero: questionNumber } : {}) }));
}

/** A roster with no recorded marks can follow the draft rubric without reassigning scores. */
export function alignEmptyRoster(book: Notebook, questions: NotebookQuestion[]): Notebook {
  if (matchesNotebookSource(book, questions) || book.scaleRevision !== undefined ||
      book.copies.some(copy => Object.keys(copy.points).length)) return book;
  return { ...book, questions: createNotebook(book.assignmentId, questions).questions };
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
  if (book.copies.some(copy => Object.keys(copy.points).length && !copies.includes(copy))) {
    throw new Error('Une copie déjà notée ne peut pas être retirée ou renommée ici. Passez par le carnet.');
  }
  const activeCopyId = copies.some(copy => copy.id === book.activeCopyId) ? book.activeCopyId : copies[0]?.id ?? null;
  return { ...book, copies, activeCopyId, revision: book.revision + 1 };
}
