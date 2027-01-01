import { normalizeGradeScore, sumGradeScores } from '../../shared/domain/scorePrecision.ts';
import { partitionScientificRubric } from './scientificRubricRouting.ts';
import { getRubricSubcriteria } from './rubric.ts';
import type { LocalCorrection } from './localCorrection.ts';
import { matchesNotebookSource, type Notebook, type NotebookCopy, type NotebookQuestion } from './voiceNotebook.ts';

export function correctionHistoryRoot(correction: LocalCorrection, byId: ReadonlyMap<string, LocalCorrection>): string {
  const visited = new Set([correction.id]);
  let root = correction.id;
  let previous = correction.previousCorrectionId;
  while (previous) {
    if (visited.has(previous)) return [...visited].sort()[0];
    visited.add(previous);
    root = previous;
    previous = byId.get(previous)?.previousCorrectionId;
  }
  return root;
}

function sourceScores(correction: LocalCorrection, questions: readonly NotebookQuestion[]) {
  const snapshot = correction.snapshot;
  if (!snapshot?.rubric.criteria.length) return;
  const olderIds = new Set(snapshot.rubric.criteria.map(item => item.id));
  const firstNewQuestion = questions.findIndex(q => !olderIds.has(q.parent?.id ?? q.id));
  if (firstNewQuestion >= 0) {
    // A prior correction can fill the unchanged prefix of an extended rubric,
    // but never supply marks for added questions or a changed hierarchy.
    const extra = questions.slice(firstNewQuestion);
    if (extra.some(q => q.parent || olderIds.has(q.id))) return;
    questions = questions.slice(0, firstNewQuestion);
  }
  const sourceIds = new Set(questions.map(q => q.parent?.id ?? q.id));
  if (snapshot.rubric.criteria.length !== sourceIds.size) return;
  const manualIds = new Set(snapshot.notebookTextOnly
    ? partitionScientificRubric(snapshot.rubric).diagramCriteria.map(item => item.id) : []);
  if (!snapshot.review.length || snapshot.review.length + manualIds.size !== sourceIds.size) return;
  const criteria = new Map(snapshot.rubric.criteria.map(item => [item.id, item]));
  const review = new Map(snapshot.review.map(item => [item.criterionId, item]));
  const scores = new Map<string, { points: number; maxPoints: number }>();
  for (const question of questions) {
    const criterionId = question.parent?.id ?? question.id;
    const criterion = criteria.get(criterionId);
    if (!criterion) return;
    if (question.subcriterionId) {
      if (getRubricSubcriteria(criterion).find(row => row.id === question.subcriterionId)?.maxPoints !== question.maxPoints) return;
    } else if (criterion.maxPoints !== question.maxPoints) return;
    if (manualIds.has(criterionId)) continue;
    const item = review.get(criterionId);
    if (!item || item.assessmentStatus === 'not-evaluated') return;
    let points = item.teacherPoints;
    if (question.subcriterionId) {
      const row = item.subcriteria?.find(row => row.subcriterionId === question.subcriterionId);
      if (!row || row.assessmentStatus === 'not-evaluated') return;
      points = row.points;
    } else if (item.subcriteria?.some(row => row.assessmentStatus === 'not-evaluated')) return;
    if (!Number.isFinite(points) || points < 0 || points > question.maxPoints) return;
    scores.set(question.id, { points: normalizeGradeScore(points), maxPoints: question.maxPoints });
  }
  for (const id of sourceIds) {
    const children = questions.filter(question => question.parent?.id === id);
    if (!children.length) continue;
    const criterion = criteria.get(id)!;
    if (getRubricSubcriteria(criterion).length !== children.length ||
      new Set(children.map(question => question.subcriterionId)).size !== children.length ||
      sumGradeScores(children.map(question => question.maxPoints)) !== criterion.maxPoints) return;
    if (!manualIds.has(id) && sumGradeScores(children.map(question => scores.get(question.id)!.points)) !==
      normalizeGradeScore(review.get(id)!.teacherPoints)) return;
  }
  return scores;
}

const labelKey = (label: string) => label.trim().replace(/\s+/gu, ' ').normalize('NFC').toLocaleLowerCase('fr-FR');

/** Read-only projection. Saves still belong to the notebook; archived notes and pages are never rewritten. */
export function projectNotebookCorrections(notebook: Notebook, questions: readonly NotebookQuestion[],
  corrections: readonly LocalCorrection[]): { notebook: Notebook; notImported: number } {
  const matching = corrections.filter(item => !item.assignmentId || item.assignmentId === notebook.assignmentId);
  if (!matching.length) return { notebook, notImported: 0 };
  const byId = new Map(matching.map(item => [item.id, item]));
  const versions = new Map<string, LocalCorrection>();
  const superseded = new Set(matching.filter(item => item.snapshot).flatMap(item => item.previousCorrectionId ? [item.previousCorrectionId] : []));
  for (const correction of matching) {
    if (!correction.snapshot || superseded.has(correction.id)) continue;
    const rootId = correctionHistoryRoot(correction, byId);
    const previous = versions.get(rootId);
    if (!previous || correction.createdAt > previous.createdAt
      || (correction.createdAt === previous.createdAt && correction.id > previous.id)) versions.set(rootId, correction);
  }
  if (!matchesNotebookSource(notebook, questions)) return { notebook, notImported: versions.size };
  const labelCounts = new Map<string, number>();
  for (const { label } of versions.values()) labelCounts.set(labelKey(label), (labelCounts.get(labelKey(label)) ?? 0) + 1);
  const copies = [...notebook.copies];
  let notImported = 0;
  let changed = false;
  for (const [rootId, correction] of versions) {
    if (notebook.hiddenCorrectionRoots?.includes(rootId)) continue;
    let index = copies.findIndex(item => item.archivedCorrection?.rootId === rootId || item.archivedCorrection?.id === correction.id);
    const scores = sourceScores(correction, questions);
    if (!scores) { notImported += 1; continue; }
    if (index >= 0 && copies[index].archivedCorrection?.id === correction.id) continue;
    if (index < 0 && labelCounts.get(labelKey(correction.label)) === 1) {
      const row = copies.filter(item => labelKey(item.label) === labelKey(correction.label));
      if (row.length === 1 && !row[0].archivedCorrection) index = copies.indexOf(row[0]);
    }
    const previous = copies[index];
    const label = correction.label.trim().slice(0, 120);
    const id = previous?.id ?? ('archive:' + rootId);
    if (!label || id.length > 240 || (!previous && (copies.length >= 100 || copies.some(item => item.id === id)))) {
      notImported += 1;
      continue;
    }
    const manual = new Set(previous?.archivedCorrection?.manualQuestions ?? Object.keys(previous?.points ?? {}));
    const points = { ...previous?.points };
    const anchors = { ...previous?.scoreAnchors };
    for (const question of notebook.questions) {
      const score = scores.get(question.id);
      if (manual.has(question.id) || !score) continue;
      const adjusted = score.maxPoints > 0
        ? normalizeGradeScore(score.points * question.maxPoints / score.maxPoints) : 0;
      Object.defineProperty(points, question.id, { value: adjusted, enumerable: true, writable: true, configurable: true });
      if (notebook.scaleRevision && score.maxPoints > 0) {
        Object.defineProperty(anchors, question.id, { value: score, enumerable: true, writable: true, configurable: true });
      }
    }
    const projected: NotebookCopy = { id, label: previous?.label ?? label, points,
      ...(previous?.individualBonusPoints !== undefined ? { individualBonusPoints: previous.individualBonusPoints } : {}),
      ...(Object.keys(anchors).length ? { scoreAnchors: anchors } : {}),
      archivedCorrection: { rootId, id: correction.id, manualQuestions: [...manual] } };
    if (index < 0) copies.push(projected);
    else copies[index] = projected;
    changed = true;
  }
  return { notebook: changed ? { ...notebook, copies, activeCopyId: notebook.activeCopyId ?? copies[0]?.id ?? null } : notebook, notImported };
}
