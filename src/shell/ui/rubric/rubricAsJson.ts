import type { Rubric } from '../../../correction/domain/rubric.ts';

export function rubricAsJson(rubric: Rubric): string {
  return JSON.stringify(rubric, null, 2);
}
