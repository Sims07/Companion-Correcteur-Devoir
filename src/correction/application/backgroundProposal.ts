import { sumGradeScores } from '../../shared/domain/scorePrecision.ts';

import { type BackgroundCorrectionJob } from '../domain/backgroundCorrection.ts';
import type { Rubric } from '../domain/rubric.ts';

export function mergeCriteria(previous: BackgroundCorrectionJob['partialCriteria'], next: BackgroundCorrectionJob['partialCriteria']) {
  const byId = new Map(previous.map((criterion) => [criterion.criterionId, criterion]));
  for (const criterion of next) byId.set(criterion.criterionId, criterion);
  return [...byId.values()];
}

export function remainingRubric(rubric: Rubric, completed: BackgroundCorrectionJob['partialCriteria']): Rubric {
  const done = new Set(completed.map((criterion) => criterion.criterionId));
  return { ...rubric, criteria: rubric.criteria.filter((criterion) => !done.has(criterion.id)) };
}

export function createProposal(rubric: Rubric, criteria: BackgroundCorrectionJob['partialCriteria']): NonNullable<BackgroundCorrectionJob['proposal']> {
  const ordered = [...criteria].sort((left, right) => rubric.criteria.findIndex((item) => item.id === left.criterionId) - rubric.criteria.findIndex((item) => item.id === right.criterionId));
  return {
    summary: 'Correction préparée en arrière-plan : vérifiez les propositions avant de les valider.',
    criteria: ordered,
    questionsForTeacher: ordered.flatMap((criterion) => criterion.questionForTeacher ? [criterion.questionForTeacher] : []),
    finalScore: sumGradeScores(ordered.flatMap(criterion => criterion.assessmentStatus !== 'not-evaluated' ? [criterion.points]
      : criterion.independentSubcriteria ? (criterion.subcriteria ?? []).filter(sub => sub.assessmentStatus !== 'not-evaluated').map(sub => sub.points) : [])),
    scoreIncomplete: ordered.length !== rubric.criteria.length || ordered.some((criterion) => criterion.assessmentStatus === 'not-evaluated'),
  };
}
