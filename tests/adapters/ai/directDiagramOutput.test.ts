import { completionServer, readCompletionRequest } from '../../helpers/completionServer.ts';
import { describe, expect, it, vi } from 'vitest';
import { directDiagramSchema, parseDirectDiagramOutput, findSingleInvalidDiagramPoint, applyDirectDiagramPointRepair, directDiagramGenerationTokenLimit } from '../../../src/correction/adapters/ai/directDiagramOutput.ts';
import { createGradingProvider } from '../../../src/correction/adapters/ai/gradingProvider.ts';
import { diagramAnalysisDiagnostics, diagramFailureCategory } from '../../../src/evaluation/domain/scientificDiagramProtocol.ts';
import { SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC } from '../../../src/evaluation/domain/scientificDiagramFixtures.ts';

const criteria = [{ id: 'title', title: 'Titre', description: 'Examiner le titre commun.', maxPoints: 1,
  subcriteria: [{ id: 'position', title: 'Position', description: 'Situer le titre sous la composition.', scientificExpectations: ['Exclure les noms de phase.'], maxPoints: 0.66 },
    { id: 'content', title: 'Contenu', description: 'Identifier le sujet représenté.', maxPoints: 0.34 }] }];
const answer = () => ({ criteria: { title: { evidence: 'Titre sous le dessin', confidence: 'medium', questionForTeacher: '',
  subcriteria: { position: { points: 0.33, evidence: 'Titre décalé' }, content: { points: 0.34, evidence: 'Sujet précisé' } } } } });
const stream = (raw: string, done_reason = 'stop') => new Response(
  JSON.stringify({ message: { content: raw } }) + '\n' + JSON.stringify({ done: true, done_reason }) + '\n');
const request = { question: 'Vérifier le dessin', rubric: JSON.stringify({ title: 'Dessin', criteria }),
  images: [{ mimeType: 'image/png', base64: 'aW1hZ2U=', fileName: 'copy.png' }], directGenerativeVision: true };

describe('compact direct diagram output', () => {
  it('rejects an unresolved inspection instead of persisting provisional points', () => {
    const raw = JSON.stringify({ ...answer(), inspection: { kind: 'visual', detail: 'Pointe' } });
    expect(() => parseDirectDiagramOutput(raw, criteria)).toThrow('[diagram-output:inspection]');
  });

  it('extracts only the invalid leaf when a conversational model repeats the full criterion', async () => {
    const bad = answer();
    bad.criteria.title.subcriteria.position.points = 1;
    const repeated = answer();
    repeated.criteria.title.subcriteria.position.points = 0;
    repeated.criteria.title.subcriteria.content.points = 0;
    const fetchMock = vi.fn().mockResolvedValueOnce(stream(JSON.stringify(bad)))
      .mockResolvedValueOnce(stream(JSON.stringify(repeated)));
    const raw = await createGradingProvider({ endpoint: 'http://localhost:11434',
      analysisModel: 'qwen3.5:4b', correctionMethod: 'generative' }, completionServer(fetchMock)).generate(request);
    expect(JSON.parse(raw).finalScore).toBe(0.34);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });


  it('handles all 19 real fixture targets with mixed zero, partial and maximum marks', () => {
    const rubric = SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC;
    const values = Object.fromEntries(rubric.criteria.map(c => [c.id, {
      evidence: 'Observation du dessin', confidence: 'medium', questionForTeacher: '',
      subcriteria: Object.fromEntries(c.subcriteria!.map((s, i) => [s.id, {
        points: i % 3 === 0 ? 0 : i % 3 === 1 ? 0.1 : s.maxPoints, evidence: 'Détail visible',
      }])),
    }]));
    const parsed = JSON.parse(parseDirectDiagramOutput(JSON.stringify({ criteria: values }), rubric.criteria));
    expect(parsed.criteria.flatMap((c: {subcriteria: unknown[]}) => c.subcriteria)).toHaveLength(19);
    expect(parsed.finalScore).toBeGreaterThan(0);
    expect(parsed.finalScore).toBeLessThan(10);
  });
  it('computes partial decimal totals without asking the model to add or changing leaf marks', () => {
    const parsed = JSON.parse(parseDirectDiagramOutput(JSON.stringify(answer()), criteria));
    expect(parsed.finalScore).toBe(0.67);
    expect(parsed.criteria[0].points).toBe(0.67);
    expect(parsed.criteria[0].subcriteria.map((s: {points: number}) => s.points)).toEqual([0.33, 0.34]);
  });
  it('requires each real rubric ID as a named schema property, not alternatives in an array', () => {
    const schema = directDiagramSchema(criteria);
    expect(JSON.stringify(schema)).not.toContain('anyOf');
    expect(JSON.stringify(schema)).toContain('position');
    expect(JSON.stringify(schema)).not.toContain('finalScore');
    expect(JSON.parse(JSON.stringify(schema)).properties.criteria.properties.title.properties.subcriteria.properties.position.properties.points)
      .toMatchObject({ type: 'number', minimum: 0, maximum: 0.66 });
    expect(JSON.stringify(schema)).not.toContain('creditFraction');
  });
  it.each(['missing-id', 'unknown-id', 'missing-evidence', 'invalid-points'])(
    'does not fabricate or clamp marks after %s', code => {
      const value = answer();
      if (code === 'missing-id') delete (value.criteria.title.subcriteria as Partial<typeof value.criteria.title.subcriteria>).position;
      if (code === 'unknown-id') Object.assign(value.criteria.title.subcriteria, { invented: { points: 0, evidence: 'x' } });
      if (code === 'missing-evidence') value.criteria.title.subcriteria.position.evidence = '';
      if (code === 'invalid-points') value.criteria.title.subcriteria.position.points = 1;
      expect(() => parseDirectDiagramOutput(JSON.stringify(value), criteria)).toThrow(`[diagram-output:${code}]`);
    });
  it('accepts a completely absent diagram with zero on every scientific subcriterion', () => {
    const rubric = SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC;
    const values = Object.fromEntries(rubric.criteria.map(c => [c.id, {
      evidence: 'Attendus absents du dessin', confidence: 'high', questionForTeacher: '',
      subcriteria: Object.fromEntries(c.subcriteria!.map(s => [s.id, {
        points: 0, evidence: 'Élément non dessiné',
      }])),
    }]));
    const parsed = JSON.parse(parseDirectDiagramOutput(JSON.stringify({ criteria: values }), rubric.criteria));
    expect(parsed.finalScore).toBe(0);
    expect(parsed.criteria.flatMap((c: { subcriteria: unknown[] }) => c.subcriteria)).toHaveLength(19);
  });
  it('pinpoints invalid marks without silently coercing them', () => {
    const bad = answer();
    bad.criteria.title.subcriteria.position.points = -0.33;
    expect(() => parseDirectDiagramOutput(JSON.stringify(bad), criteria))
      .toThrow(/\[diagram-output:invalid-points\].*title\.subcriteria\.position\.points.*entre 0 et 0\.66.*-0\.33/);
    const notANumber = JSON.stringify(answer()).replace('"points":0.33', '"points":"0.33"');
    expect(() => parseDirectDiagramOutput(notANumber, criteria))
      .toThrow(/\[diagram-output:invalid-points\].*position\.points.*reçu : string/);
  });

  it('preserves the original C model decisions: 18 zeros and only the horizontal title at 0.33 points', () => {
    const rubric = SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC;
    const result = Object.fromEntries(rubric.criteria.map(criterion => [criterion.id, {
      evidence: 'Constat depuis le dessin', confidence: 'high', questionForTeacher: '',
      subcriteria: Object.fromEntries(criterion.subcriteria!.map(sub => [sub.id, {
        points: sub.id === 'title-horizontal' ? sub.maxPoints : 0,
        evidence: sub.id === 'title-horizontal'
          ? 'Le titre est écrit horizontalement.' : 'Attendu absent ou incorrect.',
      }])),
    }]));
    const output = JSON.parse(parseDirectDiagramOutput(JSON.stringify({ criteria: result }), rubric.criteria));
    const all = output.criteria.flatMap((criterion: {subcriteria: {subcriterionId: string; points: number}[]}) => criterion.subcriteria);
    expect(all).toHaveLength(19);
    expect(output.finalScore).toBe(0.33);
    expect(all.filter((sub: {points: number}) => sub.points > 0)).toEqual([
      { subcriterionId: 'title-horizontal', points: 0.33, evidence: 'Le titre est écrit horizontalement.' },
    ]);
    expect(SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC.criteria.flatMap(c => c.subcriteria!)
      .find(sub => sub.id === 'title-horizontal')?.maxPoints).toBe(0.33);
  });

  it('uses a targeted repair for the original binary 1 error without redistributing zero points', async () => {
    const rubric = SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC;
    const make = (horizontalPoints: number) => ({ criteria: Object.fromEntries(rubric.criteria.map(criterion => [
      criterion.id, {
        evidence: 'Observation visuelle du dessin', confidence: 'high', questionForTeacher: '',
        subcriteria: Object.fromEntries(criterion.subcriteria!.map(sub => [sub.id, {
          points: sub.id === 'title-horizontal' ? horizontalPoints : 0,
          evidence: sub.id === 'title-horizontal' ? 'Le titre est écrit horizontalement.' : 'Attendu absent.',
        }])),
      },
    ])) });
    const mock = vi.fn().mockResolvedValueOnce(stream(JSON.stringify(make(1))))
      .mockResolvedValueOnce(stream(JSON.stringify({
        points: 0.33, evidence: 'Le titre est bien écrit horizontalement.',
      })));
    const raw = await createGradingProvider({ endpoint: 'http://localhost:11434',
      analysisModel: 'qwen3.5:4b', correctionMethod: 'generative' }, completionServer(mock)).generate({
        ...request, rubric: JSON.stringify(rubric),
      });
    expect(mock).toHaveBeenCalledTimes(2);
    const output = JSON.parse(raw);
    const all = output.criteria.flatMap((c: {subcriteria: {points: number}[]}) => c.subcriteria);
    expect(all.filter((s: {points: number}) => s.points > 0)).toHaveLength(1);
    expect(output.finalScore).toBe(0.33);
    const bodies = mock.mock.calls.map(c => readCompletionRequest(String(c[1]?.body)));
    expect(bodies[0].format.properties.criteria.properties.title.properties.subcriteria.properties['title-horizontal'].properties.points)
      .toMatchObject({ minimum: 0, maximum: 0.33 });
    expect(bodies[0].messages[0].content).toContain('maxPoints: 0.33');
    expect(bodies[0].messages[0].content).not.toContain('creditFraction');
    expect(bodies[1].messages[0].content).toContain('title.subcriteria.title-horizontal.points');
    expect(bodies[1].messages[0].content).toContain('0 à 0.33');
    expect(Object.keys(bodies[1].format.properties).sort()).toEqual(['evidence', 'points']);
    expect(bodies[1].messages[0].content).not.toContain('renvoie le JSON COMPLET');
    expect(bodies[1].messages[0].images).toEqual(bodies[0].messages[0].images);
  });

  it('repairs one invalid mark without changing an already valid score elsewhere', async () => {
    const bad = answer();
    bad.criteria.title.subcriteria.position.points = -0.33;
    const fetchMock = vi.fn().mockResolvedValueOnce(stream(JSON.stringify(bad)))
      .mockResolvedValueOnce(stream(JSON.stringify({ points: 0, evidence: 'Position incorrecte' })));
    const raw = await createGradingProvider({ endpoint: 'http://localhost:11434',
      analysisModel: 'qwen3.5:4b', correctionMethod: 'generative' }, completionServer(fetchMock)).generate(request);
    const result = JSON.parse(raw);
    expect(result.finalScore).toBe(0.34);
    expect(result.criteria[0].subcriteria.map((s: {points:number})=>s.points)).toEqual([0, 0.34]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const first = readCompletionRequest(fetchMock.mock.calls[0]![1].body);
    const repair = readCompletionRequest(fetchMock.mock.calls[1]![1].body);
    expect(first.messages[0].content).toContain('jamais une chaîne, null ou une pénalité négative');
    for (const body of [first, repair]) {
      expect(body.messages[0].content).toContain('Examiner le titre commun.');
      expect(body.messages[0].content).toContain('Situer le titre sous la composition.');
      expect(body.messages[0].content).toContain('Exclure les noms de phase.');
    }
    expect(repair.messages[0].content).not.toContain('Identifier le sujet représenté.');
    expect(repair.messages[0].content).toContain('0 à 0.66');
    expect(repair.messages[0].images).toEqual(first.messages[0].images);
    expect(Object.keys(repair.format.properties).sort()).toEqual(['evidence','points']);
  });
  it('rejects a repeated invalid single-point repair rather than manufacturing a score', async () => {
    const bad = answer();
    bad.criteria.title.subcriteria.position.points = -0.5;
    const fetchMock = vi.fn().mockResolvedValueOnce(stream(JSON.stringify(bad)))
      .mockResolvedValueOnce(stream(JSON.stringify({ points: -0.5, evidence: 'Toujours négatif' })));
    await expect(createGradingProvider({ endpoint: 'http://localhost:11434',
      analysisModel: 'qwen3.5:4b', correctionMethod: 'generative' }, completionServer(fetchMock)).generate(request))
      .rejects.toThrow(/\[diagram-output:invalid-points\].*position\.points/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('refuses to silently clamp an invalid 1-point observation to a 0.33 maximum', () => {
    const first = answer();
    first.criteria.title.subcriteria.position.points = 1;
    const original = JSON.stringify(first);
    const issue = findSingleInvalidDiagramPoint(original, criteria);
    expect(issue).toMatchObject({ criterionId: 'title', subcriterionId: 'position', maximum: 0.66 });
    expect(() => applyDirectDiagramPointRepair(original, JSON.stringify({
      points: 1, evidence: 'Position visible',
    }), issue!, criteria)).toThrow('[diagram-output:invalid-points]');
    expect(first.criteria.title.subcriteria.position.points).toBe(1);
  });

  it('repairs multiple invalid marks together without a second full-rubric grading', async () => {
    const original = answer();
    original.criteria.title.subcriteria.position.points = 1;
    original.criteria.title.subcriteria.content.points = -1;
    expect(findSingleInvalidDiagramPoint(JSON.stringify(original), criteria)).toBeNull();
    const fetchMock = vi.fn().mockResolvedValueOnce(stream(JSON.stringify(original)))
      .mockResolvedValueOnce(stream(JSON.stringify({ corrections: {
        item1: { points: 0, evidence: 'Titre incorrectement placé' },
        item2: { points: 0.34, evidence: 'Sujet précis' },
      } })));
    const result = await createGradingProvider({ endpoint: 'http://localhost:11434',
      analysisModel: 'qwen3.5:4b', correctionMethod: 'generative' }, completionServer(fetchMock)).generate(request);
    expect(JSON.parse(result).criteria[0].subcriteria.map((item: {points: number}) => item.points)).toEqual([0, 0.34]);
    expect(JSON.parse(result).finalScore).toBe(0.34);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const repairRequest = readCompletionRequest(fetchMock.mock.calls[1]![1].body);
    expect(repairRequest.format.properties.criteria).toBeUndefined();
    expect(Object.keys(repairRequest.format.properties.corrections.properties)).toEqual(['item1', 'item2']);
    expect(repairRequest.messages[0].content).toContain('UNIQUEMENT');
    expect(repairRequest.messages[0].content).toContain('Exclure les noms de phase.');
    expect(repairRequest.messages[0].content).toContain('Identifier le sujet représenté.');
    expect(repairRequest.messages[0].images).toEqual(['aW1hZ2U=']);
  });

  it('never changes valid scores when two other notes need repair', async () => {
    const rubric = SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC;
    const initial = { criteria: Object.fromEntries(rubric.criteria.map((criterion) => [
      criterion.id, { evidence: 'Observation visuelle', confidence: 'high', questionForTeacher: '',
        subcriteria: Object.fromEntries(criterion.subcriteria!.map((sub) => [
          sub.id, { points: sub.id === 'title-horizontal' || sub.id === 'title-centered' ? 1 : 0,
            evidence: sub.id === 'title-horizontal' ? 'Titre horizontal' : 'Attendu absent' },
        ])) },
    ])) };
    const fetchMock = vi.fn().mockResolvedValueOnce(stream(JSON.stringify(initial)))
      .mockResolvedValueOnce(stream(JSON.stringify({ corrections: {
        item1: { points: 0, evidence: 'Pas centré' },
        item2: { points: 0.33, evidence: 'Titre horizontal lisible' },
      } })));
    const result = JSON.parse(await createGradingProvider({ endpoint: 'http://localhost:11434',
      analysisModel: 'qwen3.5:4b', correctionMethod: 'generative' }, completionServer(fetchMock)).generate({
        ...request, rubric: JSON.stringify(rubric),
      }));
    const leaves = result.criteria.flatMap((c: {subcriteria: {subcriterionId:string;points:number}[]}) => c.subcriteria);
    expect(leaves.filter((s: {points:number}) => s.points > 0)).toEqual([
      { subcriterionId: 'title-horizontal', points: 0.33, evidence: 'Titre horizontal lisible' },
    ]);
    expect(result.finalScore).toBe(0.33);
  });

  it('exports the rejected criterion and value after an unsuccessful targeted repair, without raw errors', async () => {
    const bad = answer();
    bad.criteria.title.subcriteria.position.points = 1;
    const mock = vi.fn().mockResolvedValueOnce(stream(JSON.stringify(bad)))
      .mockResolvedValueOnce(stream(JSON.stringify({ points: 1, evidence: 'Reste invalide' })));
    let reportedError = '';
    try {
      await createGradingProvider({ endpoint: 'http://localhost:11434', analysisModel: 'qwen3.5:4b',
        correctionMethod: 'generative' }, completionServer(mock)).generate(request);
    } catch (e) {
      reportedError = String(e instanceof Error ? e.message : e);
    }
    const diagnostics = diagramAnalysisDiagnostics({ error: reportedError });
    expect(diagnostics.invalidPoints).toEqual([{
      path: 'title.subcriteria.position.points', maximum: 0.66, received: 1,
    }]);
    expect(diagnostics.outputFailure).toBe('invalid-points');
    expect(JSON.stringify(diagnostics)).not.toContain('Reste invalide');
    expect(diagramAnalysisDiagnostics({
      error: 'private@example.fr [diagram-point:private@key/position:0.66:1]',
    }).invalidPoints).toBeUndefined();
  });

  it('rejects an attempted patch containing additional scores or empty evidence', () => {
    const invalid = answer();
    invalid.criteria.title.subcriteria.position.points = 1;
    const original = JSON.stringify(invalid);
    const issue = findSingleInvalidDiagramPoint(original, criteria)!;
    expect(() => applyDirectDiagramPointRepair(original, JSON.stringify({
      points: 0.66, evidence: 'Position conforme', otherCriterion: 1,
    }), issue, criteria)).toThrow('[diagram-output:unknown-id]');
    expect(() => applyDirectDiagramPointRepair(original, JSON.stringify({
      points: 0.66, evidence: '',
    }), issue, criteria)).toThrow('[diagram-output:missing-evidence]');
  });

  it.each(['qwen3.5:4b', 'qwen3.5:9b'])('repairs only once with images and exact IDs for %s', async model => {
    const bad = answer();
    delete (bad.criteria.title.subcriteria as Partial<typeof bad.criteria.title.subcriteria>).position;
    const fetchMock = vi.fn().mockResolvedValueOnce(stream(JSON.stringify(bad))).mockResolvedValueOnce(stream(JSON.stringify(answer())));
    const trace = vi.fn();
    const raw = await createGradingProvider({ endpoint: 'http://localhost:11434', analysisModel: model,
      correctionMethod: 'generative' }, completionServer(fetchMock)).generate(request, undefined, undefined, undefined, trace);
    expect(JSON.parse(raw).finalScore).toBe(0.67);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const bodies = fetchMock.mock.calls.map(c => readCompletionRequest(c[1].body));
    for (const body of bodies) {
      expect(body.model).toBe(model);
      expect(body.think).toBe(false);
      expect(body.messages[0].images).toEqual(['aW1hZ2U=']);
      expect(body.messages[0].content).not.toContain('transcription_etudiant');
    }
    for (const body of bodies) expect(body.messages[0].content).toContain('légende → cible observée');
    expect(trace.mock.calls.map(c => c[0].promptVersion)).toEqual([7, 7]);
    expect(bodies[1].messages[0].content).toContain('missing-id');
    expect(trace.mock.calls.map(c => c[0].promptId)).toEqual(['diagram.direct-grading', 'diagram.direct-repair']);
  });
  it('rejects a second invalid answer with a safe, exportable validation reason', async () => {
    const fetchMock = vi.fn(async () => stream('{'));
    await expect(createGradingProvider({ endpoint: 'http://localhost:11434', analysisModel: 'qwen3.5:4b',
      correctionMethod: 'generative' }, completionServer(fetchMock)).generate(request)).rejects.toThrow('[diagram-output:invalid-json]');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const error = 'secret [diagram-output:invalid-json]';
    expect(diagramAnalysisDiagnostics({ error }).outputFailure).toBe('invalid-json');
    expect(JSON.stringify(diagramAnalysisDiagnostics({ error }))).not.toContain('secret');
    expect(diagramFailureCategory(error)).toBe('invalid-or-incomplete-output');
  });
  it('never accepts a length-stopped answer even if its JSON happens to be valid', async () => {
    const fetchMock = vi.fn(async () => stream(JSON.stringify(answer()), 'length'));
    await expect(createGradingProvider({ endpoint: 'http://localhost:11434', analysisModel: 'qwen3.5:9b',
      correctionMethod: 'generative' }, completionServer(fetchMock)).generate(request)).rejects.toThrow(/num_predict=2048, num_ctx=8192.*\[diagram-output:generation-limit\]/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it.each(['stop', 'length'])('recovers a teacher diagram after a reasoning-only length stop, second finish %s', async finish => {
    const completion = (delta: Record<string, string>, finish_reason: string) =>
      new Response('data: ' + JSON.stringify({ choices: [{ delta, finish_reason }] }) + '\n\ndata: [DONE]\n\n',
        { headers: { 'Content-Type': 'text/event-stream' } });
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(completion({ reasoning_content: 'Analyse du dessin' }, 'length'))
      .mockResolvedValueOnce(completion({ content: JSON.stringify(answer()) }, finish));
    const provider = createGradingProvider({ endpoint: 'https://example.invalid', apiCompatible: true,
      analysisModel: 'gemma', correctionMethod: 'generative', thinking: true, thinkingLevel: 'low' }, completionServer(fetchMock));
    const result = provider.generate({ ...request, retryDiagramGenerationLimit: true });
    if (finish === 'length') await expect(result).rejects.toThrow('[diagram-output:generation-limit]');
    else expect(JSON.parse(await result).finalScore).toBe(0.67);
    const bodies = fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toEqual({ ...bodies[0], max_tokens: bodies[0].max_tokens * 2 });
    expect(bodies[1].reasoning_effort).toBe('low');
  });
  it('honours an explicit teacher budget from the first request without doubling it after length', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response('data: ' + JSON.stringify({
      choices: [{ delta: { reasoning_content: 'Analyse' }, finish_reason: 'length' }],
    }) + '\n\ndata: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } }));
    const provider = createGradingProvider({ endpoint: 'https://example.invalid', apiCompatible: true,
      analysisModel: 'gemma', correctionMethod: 'generative', thinking: true, gradingOutputTokens: 16384 }, completionServer(fetchMock));
    await expect(provider.generate({ ...request, retryDiagramGenerationLimit: true })).rejects.toThrow('generation-limit');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body)).max_tokens).toBe(16384);
  });
  it('does not retry a failed HTTP request', async () => {
    const fetchMock = vi.fn(async () => new Response('unavailable', { status: 503 }));
    await expect(createGradingProvider({ endpoint: 'http://localhost:11434', analysisModel: 'qwen3.5:4b',
      correctionMethod: 'generative' }, completionServer(fetchMock)).generate(request)).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('keeps the same compact contract through an OpenAI-compatible multimodal endpoint', async () => {
    const fetchMock = vi.fn(async () => new Response('data: ' + JSON.stringify({ choices: [{
      delta: { content: JSON.stringify(answer()) }, finish_reason: 'stop',
    }] }) + '\n\ndata: [DONE]\n', { headers: { 'Content-Type': 'text/event-stream' } }));
    const raw = await createGradingProvider({ endpoint: 'https://example.invalid/v1/chat/completions',
      apiCompatible: true, analysisModel: 'qwen3.5:9b', correctionMethod: 'generative' }, completionServer(fetchMock)).generate(request);
    expect(JSON.parse(raw).finalScore).toBe(0.67);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('keeps an explicit uncertainty and teacher question in the final proposal', () => {
    const value = answer();
    value.criteria.title.confidence = 'low';
    value.criteria.title.questionForTeacher = 'Le titre est-il coupé sur la photo ?';
    value.criteria.title.evidence = 'preuve non disponible';
    const parsed = JSON.parse(parseDirectDiagramOutput(JSON.stringify(value), criteria));
    expect(parsed.criteria[0].confidence).toBe('low');
    expect(parsed.criteria[0].questionForTeacher).toContain('photo');
  });

  it.each(['qwen3.5:4b', 'gemma4:12b'])('reserves a larger JSON output and context budget for all 19 scientific marks with %s', async model => {
    const rubric = SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC;
    expect(directDiagramGenerationTokenLimit(criteria)).toBe(2048);
    expect(directDiagramGenerationTokenLimit(rubric.criteria)).toBe(5120);
    expect(directDiagramGenerationTokenLimit(rubric.criteria, true)).toBe(6144);
    const extended = [...rubric.criteria, {
      id: 'new-criterion', title: 'Critère supplémentaire', description: '', maxPoints: 1,
    }];
    expect(directDiagramGenerationTokenLimit(extended)).toBe(5120);
    const muchLonger = Array.from({ length: 40 }, (_, index) => ({
      id: 'criterion-' + index, title: 'Attendu ' + index, description: '', maxPoints: 1,
    }));
    expect(directDiagramGenerationTokenLimit(muchLonger)).toBe(6144);

    const scores = Object.fromEntries(rubric.criteria.map(criterion => [criterion.id, {
      evidence: 'Observations visuelles', confidence: 'high', questionForTeacher: '',
      subcriteria: Object.fromEntries(criterion.subcriteria!.map(subcriterion => [
        subcriterion.id, { points: 0, evidence: 'Élément absent' },
      ])),
    }]));
    const fetchMock = vi.fn().mockResolvedValueOnce(stream(JSON.stringify({ criteria: scores })));
    await createGradingProvider({ endpoint: 'http://localhost:11434', analysisModel: model,
      correctionMethod: 'generative' }, completionServer(fetchMock)).generate({ ...request, rubric: JSON.stringify(rubric) });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = readCompletionRequest(fetchMock.mock.calls[0]![1].body);
    expect(body.model).toBe(model);
    expect(body.options.num_predict).toBe(5120);
    expect(body.think).toBe(false);
    expect(body).not.toHaveProperty('num_ctx');
    expect(body.format.properties.criteria.required).toHaveLength(rubric.criteria.length);
  });

  it('reports an empty thinking-only generation as a token-limit failure without a costly second image evaluation', async () => {
    const exhausted = new Response([
      JSON.stringify({ message: { thinking: 'Raisonnement interne', content: '' }, done: false }),
      JSON.stringify({ message: { content: '' }, done: true, done_reason: 'length', eval_count: 2048 }),
    ].join('\n') + '\n');
    const fetchMock = vi.fn().mockResolvedValue(exhausted);
    const diagnostics = vi.fn();
    await expect(createGradingProvider({ endpoint: 'http://localhost:11434', analysisModel: 'qwen3.5:4b',
      correctionMethod: 'generative' }, completionServer(fetchMock)).generate(request, undefined, undefined, undefined, diagnostics))
      .rejects.toThrow(/done_reason=length.*\[diagram-output:generation-limit\]/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(diagnostics).toHaveBeenCalledOnce();
    expect(diagnostics.mock.calls[0]![0]).toMatchObject({
      doneReason: 'length', error: 'Limite de génération atteinte sans réponse finale.',
    });
  });

});
