import { getRubricSubcriteria, type Rubric, type RubricCriterion } from './rubric.ts';
import type { CriterionProposal, GradingProposal, SubcriterionProposal } from './grading.ts';
import { sumGradeScores } from '../../shared/domain/scorePrecision.ts';

export interface DiagramTask {
  parentIndex: number;
  criterion: RubricCriterion;
  subcriterionId?: string;
}

/** Internal IDs are unique even when teacher IDs contain delimiters. The original
 * rubric and its IDs are never changed in storage or in the review result. */
export function diagramSubcriterionPlan(rubric: Rubric): DiagramTask[] {
  return rubric.criteria.flatMap((parent, parentIndex) => {
    const subs = getRubricSubcriteria(parent);
    if (subs.length <= 1 || parent.maxPoints <= 0 || parent.correctionContract) {
      return [{ parentIndex, criterion: { ...parent, id: 'task-' + parentIndex,
        ...(subs.length ? { subcriteria: subs, expectedElements: undefined } : {}) } }];
    }
    return subs.map((sub, index) => ({
      parentIndex, subcriterionId: sub.id,
      criterion: { ...parent, id: 'task-' + parentIndex + '-' + index,
        maxPoints: sub.maxPoints, subcriteria: [sub], expectedElements: undefined },
    }));
  });
}

/** Combine independent decisions in teacher order. Missing decisions are explicitly
 * unresolved, not verified zeros. Never use a parent-level model total twice. */
export function assembleDiagramParent(parent: RubricCriterion, tasks: DiagramTask[],
  results: ReadonlyMap<string, CriterionProposal>): CriterionProposal | undefined {
  const available = tasks.flatMap(task => {
    const result = results.get(task.criterion.id);
    return result ? [result] : [];
  });
  if (!available.length) return undefined;
  if (tasks.length === 1) return { ...available[0]!, criterionId: parent.id };
  const subcriteria: SubcriterionProposal[] = getRubricSubcriteria(parent).map(sub => {
    const task = tasks.find(item => item.subcriterionId === sub.id);
    const result = task && results.get(task.criterion.id);
    const decision = result?.subcriteria?.find(item => item.subcriterionId === sub.id);
    if (!decision) return { subcriterionId: sub.id, title: sub.title, maxPoints: sub.maxPoints,
      points: 0, evidence: 'Sous-critère non évalué : une nouvelle analyse est nécessaire.',
      assessmentStatus: 'not-evaluated', evidenceStatus: 'needs-review',
      questionForTeacher: 'Évaluer : ' + sub.title };
    return { ...decision,
      diagramAssessment: { rationale: result!.rationale, confidence: result!.confidence,
        questionForTeacher: result!.questionForTeacher, annotationSuggestion: result!.annotationSuggestion, pageNumber: result!.pageNumber },
      ...(result?.assessmentStatus === 'not-evaluated'
      ? { assessmentStatus: 'not-evaluated' as const } : {}) };
  });
  const incomplete = subcriteria.some(sub => sub.assessmentStatus === 'not-evaluated');
  const join = (items: (string | undefined)[]) => [...new Set(items.filter((item): item is string => !!item))].join('\n');
  const questions = join([...available.map(item => item.questionForTeacher), ...subcriteria.map(item => item.questionForTeacher)]);
  const pages = [...new Set(available.map(item => item.pageNumber))];
  return {
    criterionId: parent.id,
    independentSubcriteria: true,
    points: sumGradeScores(subcriteria.map(sub => sub.points)),
    subcriteria,
    evidence: subcriteria.map(sub => sub.title + ' : ' + sub.evidence).join('\n'),
    rationale: join(available.map(item => item.rationale)),
    confidence: incomplete || available.some(item => item.confidence === 'low') ? 'low'
      : available.some(item => item.confidence === 'medium') ? 'medium'
        : available.some(item => item.confidence === 'high') ? 'high' : null,
    ...(incomplete ? { assessmentStatus: 'not-evaluated' as const } : {}),
    ...(questions ? { questionForTeacher: questions } : {}),
    ...(pages.length === 1 && pages[0] !== undefined ? { pageNumber: pages[0] } : {}),
    ...(join(available.map(item => item.annotationSuggestion)) ? { annotationSuggestion: join(available.map(item => item.annotationSuggestion)) } : {}),
  };
}

export function assembleDiagramProposal(rubric: Rubric, tasks: DiagramTask[],
  results: ReadonlyMap<string, CriterionProposal>, questions: string[]): GradingProposal {
  const criteria = rubric.criteria.flatMap((parent, index) => {
    const result = assembleDiagramParent(parent, tasks.filter(task => task.parentIndex === index), results);
    return result ? [result] : [];
  });
  const incomplete = criteria.length !== rubric.criteria.length || criteria.some(item => item.assessmentStatus === 'not-evaluated');
  return {
    summary: 'Proposition visuelle à vérifier.', criteria,
    questionsForTeacher: [...new Set([...questions, ...criteria.flatMap(item => item.questionForTeacher ? [item.questionForTeacher] : [])])],
    finalScore: sumGradeScores(criteria.flatMap(item => item.assessmentStatus !== 'not-evaluated' ? [item.points]
      : item.independentSubcriteria ? (item.subcriteria ?? []).filter(sub => sub.assessmentStatus !== 'not-evaluated').map(sub => sub.points) : [])),
    ...(incomplete ? { scoreIncomplete: true } : {}),
  };
}
