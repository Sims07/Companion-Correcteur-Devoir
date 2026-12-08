import { expect, it } from 'vitest';
import { referenceQuestion, type ReferenceExample } from '../../../src/evaluation/domain/referenceComparison.ts';

it('withholds the assessed copy even when it precedes or follows the reference in the corpus', () => {
  const examples = new Map<string, ReferenceExample>([
    ['one', { response: 'Aucune réponse', marks: { total: 0 } }],
    ['two', { response: 'Réponse partielle', marks: { total: 1 } }],
  ]);
  for (const [heldOut, other] of [['one', 'two'], ['two', 'one']]) {
    const prompt = referenceQuestion('Question de biologie', heldOut, examples);
    expect(prompt).not.toContain(examples.get(heldOut)!.response);
    expect(prompt).toContain(JSON.stringify(examples.get(other)));
  }
});
