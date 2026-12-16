import { expect, it, vi } from 'vitest';
import { createOllamaProvider } from '../../../src/correction/adapters/ai/ollamaProvider.ts';

const question = 'Comparer deux observations.';
const transcription = 'Une observation synthétique et correctement justifiée.';
const criteria = Array.from({ length: 10 }, (_, index) => ({
  id: 'c' + index, title: 'Critère ' + index, description: 'Comparer les éléments observés.', maxPoints: 1,
}));
const proposal = (criterionId: string) => JSON.stringify({
  criterionId, points: 1, evidence: 'observation synthétique', rationale: 'Justifié', confidence: 'high',
});
const request = (count: number) => ({ question, transcription, rubric: JSON.stringify({ title: 'Test', criteria: criteria.slice(0, count) }) });
const responses = (id: string, text: string) => new Response('data: ' + JSON.stringify({
  type: 'response.completed', response: { id, status: 'completed', output: [
    { type: 'message', content: [{ type: 'output_text', text }] },
  ] },
}) + '\n\n', { headers: { 'Content-Type': 'text/event-stream' } });

it('runs at most eight text criteria concurrently and merges out-of-order results in rubric order', async () => {
  const running: Array<{ id: string; resolve: () => void }> = [];
  let active = 0;
  let peak = 0;
  const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
    const id = JSON.parse(String(init?.body)).format.properties.criterionId.enum[0] as string;
    peak = Math.max(peak, ++active);
    await new Promise<void>(resolve => running.push({ id, resolve }));
    active--;
    return new Response(JSON.stringify({ message: { content: proposal(id) }, done: true, done_reason: 'stop' }) + '\n',
      { headers: { 'Content-Type': 'application/x-ndjson' } });
  });
  const provider = createOllamaProvider({ endpoint: 'http://localhost:11434', model: 'test',
    textCriteriaExecution: { concurrency: 8, sharedContext: false } }, fetcher);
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
  const provider = createOllamaProvider({ endpoint: 'https://macmini.local/v1/responses', apiCompatible: true,
    model: 'test', textCriteriaExecution: { concurrency: 1, sharedContext: true } }, fetcher);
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
  const provider = createOllamaProvider({ endpoint: 'https://macmini.local/v1/responses', apiCompatible: true,
    model: 'test', textCriteriaExecution: { concurrency: 2, sharedContext: true } }, fetcher);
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
