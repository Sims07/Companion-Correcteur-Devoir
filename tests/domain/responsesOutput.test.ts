import { describe, expect, it } from 'vitest';
import { ResponsesOutput, responsesOutcome } from '../../src/shared/domain/responsesOutput.ts';

const message = (...texts: string[]) => ({
  type: 'message' as const, content: texts.map(text => ({ type: 'output_text', text })),
});

describe('Responses output reconciliation', () => {
  it('orders indexed parts and fills omitted terminal content without duplicating snapshots', () => {
    const output = new ResponsesOutput();
    output.consume({ type: 'response.output_text.delta', output_index: 0, content_index: 1, delta: 'conclusion' });
    output.consume({ type: 'response.output_text.delta', output_index: 0, content_index: 0, delta: 'pré' });
    output.consume({ type: 'response.output_text.done', output_index: 0, content_index: 0, text: 'préface ' });
    output.consume({ type: 'response.output_item.done', output_index: 0, item: message('préface ', 'conclusion') });
    expect(output.reconcile({ status: 'completed', output: [message('préface ', '')] }).output_text)
      .toBe('préface conclusion');
  });

  it('rejects incompatible confirmed texts instead of choosing a grade', () => {
    const output = new ResponsesOutput();
    output.consume({ type: 'response.output_text.delta', delta: '{"points":1}' });
    expect(() => output.reconcile({ status: 'completed', output_text: '{"points":0}' })).toThrow('incohérent');
  });

  it('keeps reasoning separate and never promotes fragments on an incomplete response', () => {
    const output = new ResponsesOutput();
    output.consume({ type: 'response.reasoning_text.delta', delta: '{"points":0}' });
    output.consume({ type: 'response.output_text.delta', delta: '{"points":1}' });
    expect(output.streamedReasoning).toBe('{"points":0}');
    expect(output.reconcile({ status: 'incomplete', output: [] }).output_text).toBeUndefined();
  });
});

it('classifies recoverable syntax only after confirmation of generation completion', () => {
  const malformed = '{"criteria":{"x":{"points":0}}';
  expect(responsesOutcome({ status: 'completed' }, malformed, true)).toBe('json-repairable');
  expect(responsesOutcome({ status: 'completed' }, '{"criteria":[1,]}', true)).toBe('json-repairable');
  expect(responsesOutcome({ status: 'completed' }, '{"criteria":[1}', true)).toBe('json-invalid');
  expect(responsesOutcome({}, malformed, true)).toBe('json-invalid');
  // Scalars have valid JSON syntax. The grading validator rejects incompatible values.
  expect(responsesOutcome({ status: 'completed' }, 'null', true)).toBe('json-valid');
  expect(responsesOutcome({ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } }, malformed, true)).toBe('length');
});

it('recognizes the completed nested rubric incident without asserting business validity', () => {
  const raw = '{"criteria":{"task-2-0":{"evidence":"Libellés visibles","confidence":"high","questionForTeacher":"","subcriteria":{"legends-horizontal":{"points":0.5,"evidence":"Écriture horizontale"}}}}';
  const completed = { status: 'completed', usage: { output_tokens: 132 } };
  expect(responsesOutcome(completed, raw, true, 2048)).toBe('json-repairable');
  expect(responsesOutcome(completed, raw + '}', true, 2048)).toBe('json-valid');
  expect(responsesOutcome(completed, raw, true, 2048)).not.toBe('json-valid');
  expect(responsesOutcome({ ...completed, status: 'incomplete' }, raw, true, 2048)).toBe('incomplete');
});
