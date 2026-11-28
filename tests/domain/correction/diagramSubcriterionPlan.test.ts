import { describe, expect, it } from 'vitest';
import { assembleDiagramProposal, diagramSubcriterionPlan } from '../../../src/correction/domain/diagramSubcriterionPlan.ts';
import type { CriterionProposal } from '../../../src/correction/domain/grading.ts';
import type { Rubric } from '../../../src/correction/domain/rubric.ts';

const rubric: Rubric = { title: 'Mitose', criteria: [
  { id: 'parent', title: 'Dessin', description: 'Contexte parent', maxPoints: 1, subcriteria: [
    { id: 'a', title: 'A', description: 'Attendu A', maxPoints: .5 },
    { id: 'b', title: 'B', description: 'Attendu B', maxPoints: .5 },
  ] },
  { id: 'task-0-0', title: 'Global', description: '', maxPoints: -1 },
] };
describe('diagram subcriterion plan', () => {
  it('keeps context and weights while assigning unique internal IDs', () => {
    const tasks = diagramSubcriterionPlan(rubric);
    expect(tasks).toHaveLength(3);
    expect(new Set(tasks.map(task => task.criterion.id)).size).toBe(3);
    expect(tasks[0]?.criterion).toMatchObject({ description: 'Contexte parent', maxPoints: .5, subcriteria: [rubric.criteria[0]!.subcriteria![0]] });
    expect(tasks[2]?.criterion.maxPoints).toBe(-1);
    expect(rubric.criteria[0]?.subcriteria).toHaveLength(2);
  });
  it('preserves a successful sibling and never treats a missing decision as an evaluated zero', () => {
    const tasks = diagramSubcriterionPlan(rubric);
    const result: CriterionProposal = { criterionId: tasks[0]!.criterion.id, points: .5, confidence: 'high', rationale: '', evidence: 'Visible', subcriteria: [
      { subcriterionId: 'a', title: 'A', points: .5, maxPoints: .5, evidence: 'Visible' },
    ] };
    const proposal = assembleDiagramProposal(rubric, tasks, new Map([[result.criterionId, result]]), []);
    expect(proposal).toMatchObject({ scoreIncomplete: true, finalScore: .5, criteria: [{ criterionId: 'parent', assessmentStatus: 'not-evaluated', subcriteria: [
      { subcriterionId: 'a', points: .5, evidence: 'Visible' },
      { subcriterionId: 'b', points: 0, assessmentStatus: 'not-evaluated' },
    ] }] });
  });
});

it('keeps the original legacy subcriterion ID for a one-leaf parent', () => {
  const original: Rubric = { title: 'Legacy', criteria: [{ id: 'legacy', title: 'Dessin', description: '', maxPoints: 1, expectedElements: [{ label: 'Attendu', points: 1 }] }] };
  const task = diagramSubcriterionPlan(original)[0]!;
  expect(task.criterion.subcriteria?.[0]?.id).toBe('legacy-subcriterion-1');
});
