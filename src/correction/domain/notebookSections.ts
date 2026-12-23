import { sumGradeScores } from '../../shared/domain/scorePrecision.ts';
import type { NotebookQuestion } from './voiceNotebook.ts';

/** Use rubric identities, never labels or positions, to keep mixed rubrics selectable. */
export function notebookSections(questions: NotebookQuestion[], points: Record<string, number>) {
  const groups = new Map<string, NotebookQuestion[]>();
  for (const question of questions) {
    const key = question.parent ? 'parent:' + question.parent.id : 'leaf:' + question.id;
    const items = groups.get(key) ?? [];
    items.push(question);
    groups.set(key, items);
  }
  const sections = Array.from(groups, ([id, items], index) => {
    const heading = items[0].parent ?? items[0];
    const scores = items.flatMap(item => Object.hasOwn(points, item.id) ? [points[item.id]] : []);
    return {
      id, items, label: heading.label, number: heading.numero ?? String(index + 1),
      maximum: sumGradeScores(items.map(item => item.maxPoints)),
      total: scores.length ? sumGradeScores(scores) : null,
      missing: items.length - scores.length,
    };
  });
  // Keep the rubric number, distinguishing repeated shortcuts in display order.
  const seen = new Map<string, number>();
  return sections.map(section => {
    const number = String(section.number);
    const occurrence = (seen.get(number) ?? 0) + 1;
    seen.set(number, occurrence);
    return occurrence === 1 ? section : { ...section, number: number + ' (' + occurrence + ')' };
  });
}
