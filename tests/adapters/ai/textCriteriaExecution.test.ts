import { completionServer, readCompletionRequest } from '../../helpers/completionServer.ts';
import { expect, it, vi } from 'vitest';
import { createGradingProvider } from '../../../src/correction/adapters/ai/gradingProvider.ts';

const question = 'Comparer deux observations.';
const transcription = 'Une observation synthétique et correctement justifiée.';
const criteria = Array.from({ length: 10 }, (_, index) => ({
  id: 'c' + index, title: 'Critère ' + index, description: 'Comparer les éléments observés.', maxPoints: 1,
}));
const proposal = (criterionId: string) => JSON.stringify({
  criterionId, points: 1, evidence: 'observation synthétique', rationale: 'Justifié', confidence: 'high',
});
const request = (count: number) => ({ question, transcription, rubric: JSON.stringify({ title: 'Test', criteria: criteria.slice(0, count) }) });
const responses = (id: string, text: string, outputTokens?: number) => new Response('data: ' + JSON.stringify({
  type: 'response.completed', response: { id, status: 'completed',
    ...(outputTokens === undefined ? {} : { usage: { input_tokens: 100, output_tokens: outputTokens, output_tokens_details: { reasoning_tokens: 0 } } }),
    output: [
    { type: 'message', content: [{ type: 'output_text', text }] },
  ] },
}) + '\n\n', { headers: { 'Content-Type': 'text/event-stream' } });

it('runs at most eight text criteria concurrently and merges out-of-order results in rubric order', async () => {
  const running: Array<{ id: string; resolve: () => void }> = [];
  let active = 0;
  let peak = 0;
  const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
    const id = readCompletionRequest(String(init?.body)).format.properties.criterionId.enum[0] as string;
    peak = Math.max(peak, ++active);
    await new Promise<void>(resolve => running.push({ id, resolve }));
    active--;
    return new Response(JSON.stringify({ message: { content: proposal(id) }, done: true, done_reason: 'stop' }) + '\n',
      { headers: { 'Content-Type': 'application/x-ndjson' } });
  });
  const provider = createGradingProvider({ endpoint: 'http://localhost:11434', model: 'test',
    textCriteriaExecution: { concurrency: 8, sharedContext: false } }, completionServer(fetcher));
  const pending = provider.generate(request(10));
  await vi.waitFor(() => expect(running).toHaveLength(8));
  running[7].resolve();
  await vi.waitFor(() => expect(running).toHaveLength(9));
  running[8].resolve();
  await vi.waitFor(() => expect(running).toHaveLength(10));
  for (const call of [...running].reverse()) call.resolve();
  const result = JSON.parse(await pending);
  expect(peak).toBe(8);
  expect(result.criteria.map((criterion: { criterionId: string }) => criterion.criterionId)).toEqual(criteria.map(criterion => criterion.id));
  expect(result.finalScore).toBe(10);
});

it.each([false, true])('shares one local Responses parent and recovers a rejected branch (%s)', async (stale) => {
  const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    if (body.store) return responses('resp_text_parent', 'OK');
    if (body.previous_response_id && stale) {
      return Response.json({ error: 'previous_response_id expired' }, { status: 410 });
    }
    const raw = JSON.stringify(body);
    const id = raw.includes('Critère 0') ? 'c0' : 'c1';
    if (body.previous_response_id) return responses('resp_leaf_' + id, proposal(id));
    return new Response('data: ' + JSON.stringify({ choices: [{ delta: { content: proposal(id) }, finish_reason: 'stop' }] })
      + '\n\ndata: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
  });
  const provider = createGradingProvider({ endpoint: 'https://macmini.local/v1/responses', apiCompatible: true,
    model: 'test', textCriteriaExecution: { concurrency: 1, sharedContext: true } }, completionServer(fetcher));
  const result = JSON.parse(await provider.generate(request(2)));
  expect(result.criteria.map((criterion: { criterionId: string }) => criterion.criterionId)).toEqual(['c0', 'c1']);
  const calls = fetcher.mock.calls.map(([url, init]) => ({ url: String(url), body: JSON.parse(String(init?.body)), redirect: init?.redirect }));
  expect(calls.filter(call => call.body.store)).toHaveLength(1);
  expect(calls[0]).toMatchObject({ url: 'https://macmini.local/v1/responses', redirect: 'error' });
  expect(JSON.stringify(calls[0].body)).toContain(transcription);
  expect(calls[1].body).toMatchObject({ previous_response_id: 'resp_text_parent', store: false });
  expect(JSON.stringify(calls[1].body)).not.toContain(transcription);
  expect(calls[1].body).not.toHaveProperty('tools');
  if (stale) {
    expect(calls.filter(call => call.body.previous_response_id)).toHaveLength(1);
    expect(calls.slice(2).every(call => JSON.stringify(call.body).includes(transcription))).toBe(true);
    expect(calls.slice(2).every(call => call.url.startsWith('https://macmini.local/'))).toBe(true);
  } else {
    expect(calls[2].body.previous_response_id).toBe('resp_text_parent');
    expect(JSON.stringify(calls[2].body)).not.toContain(transcription);
  }
});

it('keeps a contracted question on its scoped text instead of attaching a full-copy parent', async () => {
  const fullCopy = 'Question 1\nRéponse : Passage ciblé.\nQuestion 2\nRéponse : Autre passage à exclure.';
  const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    if (body.store) return responses('resp_scope_parent', 'OK');
    if (body.previous_response_id) return responses('resp_unscoped', proposal('c1'));
    const output = JSON.stringify({ choices: [{ delta: { content: proposal('c0') }, finish_reason: 'stop' }] });
    return new Response(`data: ${output}\n\ndata: [DONE]\n\n`, { headers: { 'Content-Type': 'text/event-stream' } });
  });
  const provider = createGradingProvider({ endpoint: 'https://macmini.local/v1/responses', apiCompatible: true,
    model: 'test', textCriteriaExecution: { concurrency: 2, sharedContext: true } }, completionServer(fetcher));
  const contract = { question: { id: '1', instruction: 'Justifier le choix.' }, expectedRelation: 'Justification',
    acceptedAlternatives: '', contradictions: '' };
  await provider.generate({ question, transcription: fullCopy, rubric: JSON.stringify({ title: 'Test',
    criteria: [{ ...criteria[0], correctionContract: contract }, criteria[1]],
  }) });
  const calls = fetcher.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
  const scoped = calls.find(body => !body.store && !body.previous_response_id);
  expect(scoped).toBeDefined();
  expect(JSON.stringify(scoped)).toContain('Passage ciblé.');
  expect(JSON.stringify(scoped)).not.toContain('Autre passage à exclure.');
});

it('retries a Responses branch cut at the output limit despite completed status', async () => {
  const calls: Array<{ max_output_tokens: number; input: unknown; previous_response_id: string; reasoning: { effort: string } }> = [];
  const truncated = '{"criterionId":"c0","points":1,"rationale":"Justification interr';
  const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    if (body.store) return responses('resp_text_parent', 'OK');
    calls.push(body);
    return calls.length === 1 ? responses('resp_cut', truncated, body.max_output_tokens)
      : responses('resp_valid', proposal('c0'), body.max_output_tokens);
  });
  const provider = createGradingProvider({ endpoint: 'https://macmini.local/v1/responses', apiCompatible: true,
    model: 'test', thinking: false, textCriteriaExecution: { concurrency: 1, sharedContext: true } }, completionServer(fetcher));
  expect(JSON.parse(await provider.generate(request(1))).finalScore).toBe(1);
  expect(calls.map(call => call.max_output_tokens)).toEqual([1024, 2048]);
  expect(calls.map(call => call.previous_response_id)).toEqual(['resp_text_parent', 'resp_text_parent']);
  expect(calls.every(call => call.reasoning.effort === 'none')).toBe(true);
  expect(calls[1].input).toEqual(calls[0].input);
});

it('reserves more space for nine detailed subcriteria without enabling Thinking', async () => {
  const subcriteria = Array.from({ length: 9 }, (_, i) => ({ id: 's' + i, title: 'Sous-critère ' + i,
    description: 'Un attendu indépendant.', maxPoints: 1 }));
  const rubric = JSON.stringify({ title: 'Test', criteria: [{ ...criteria[0], maxPoints: 9, subcriteria }] });
  const result = JSON.stringify({ criterionId: 'c0', points: 9, evidence: 'observation synthétique',
    rationale: 'Chaque attendu a été expliqué.', confidence: 'high',
    subcriteria: subcriteria.map(({ id }) => ({ subcriterionId: id, points: 1,
      evidence: 'observation synthétique', rationale: 'L’observation explique ce point.' })) });
  const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    if (body.store) return responses('resp_text_parent', 'OK');
    // Complete JSON exactly at the budget must NOT trigger a retry.
    return responses('resp_dense', result, body.max_output_tokens);
  });
  const provider = createGradingProvider({ endpoint: 'https://macmini.local/v1/responses', apiCompatible: true,
    model: 'test', thinking: false, detailedJustifications: true, textCriteriaExecution: { concurrency: 1, sharedContext: true } }, completionServer(fetcher));
  expect(JSON.parse(await provider.generate({ question, transcription, rubric }))).toMatchObject({
    finalScore: 9, criteria: [{ subcriteria: subcriteria.map(({ id }) => ({ subcriterionId: id, rationale: 'L’observation explique ce point.' })) }],
  });
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body))).toMatchObject({
    max_output_tokens: 3072, reasoning: { effort: 'none' }, previous_response_id: 'resp_text_parent',
  });
});

it('honors a manual ceiling and does not waste a second call at the same exhausted budget', async () => {
  const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    if (body.store) return responses('resp_text_parent', 'OK');
    return responses('resp_cut', '{"criterionId":"c0","rationale":"Cou', body.max_output_tokens);
  });
  const provider = createGradingProvider({ endpoint: 'https://macmini.local/v1/responses', apiCompatible: true,
    model: 'test', thinking: false, gradingOutputTokens: 4096,
    textCriteriaExecution: { concurrency: 1, sharedContext: true } }, completionServer(fetcher));
  await expect(provider.generate(request(1))).rejects.toThrow('Critère 0 : limite de génération atteinte');
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body))).toMatchObject({ max_output_tokens: 4096, reasoning: { effort: 'none' } });
});
