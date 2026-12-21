import { completionServer, readCompletionRequest } from '../../helpers/completionServer.ts';
import { describe, expect, it, vi } from 'vitest';
import { importRubricImageWithAi } from '../../../src/correction/adapters/ai/gradingProvider.ts';
import type { ImageInput } from '../../../src/correction/ports/aiProvider.ts';
import type { RubricImportProgress } from '../../../src/correction/ports/correctionWorkspace.ts';

const image = (fileName: string): ImageInput => ({
  base64: 'aGVsbG8=',
  mimeType: 'image/png',
  fileName,
});

function response(criterionTitle = 'Membrane cellulaire') {
  return new Response(JSON.stringify({
    message: {
      content: JSON.stringify({
        title: 'Barème de biologie',
        criteria: [{ title: criterionTitle, description: 'Décrire sa fonction', maxPoints: 2 }],
      }),
    },
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

function visionResponse(content = 'Exercice 1 — Membrane cellulaire — 2 points. Attendu : décrire sa fonction.', done_reason?: string) {
  return new Response(JSON.stringify({ message: { content }, done_reason }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

describe('rubric import progress', () => {
  it('reports sending, response, parsing and completion for one image', async () => {
    const progress: RubricImportProgress[] = [];
    const fetchMock = vi.fn().mockResolvedValueOnce(visionResponse()).mockResolvedValueOnce(response()) as unknown as typeof fetch;

    const result = await importRubricImageWithAi(
      image('bareme.png'),
      { endpoint: 'http://localhost:11434', visionModel: 'qwen3-vl:4b', analysisModel: 'qwen3.5:4b' },
      completionServer(fetchMock),
      (event) => progress.push(event),
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(progress.map((event) => event.stage)).toEqual(['sending', 'vision-reading', 'vision-reading', 'page-complete', 'structuring', 'response', 'parsing', 'complete']);
    expect(progress[0].message).toContain('vision');
    expect(progress.find((event) => event.rawResponseStage === 'vision')?.rawResponse).toContain('Membrane cellulaire');
    expect(progress.find((event) => event.rawResponseStage === 'analysis')?.rawResponse).toContain('criteria');
    expect(result.rubric.criteria).toHaveLength(1);
    expect(progress.at(-1)?.message).toContain('1 critère');
    expect(progress.find((event) => event.diagnosticRun?.kind === 'vision')?.diagnosticRun).toMatchObject({ kind: 'vision', model: 'qwen3-vl:4b' });
    expect(progress.find((event) => event.diagnosticRun?.kind === 'model')?.diagnosticRun).toMatchObject({ kind: 'model', model: 'qwen3.5:4b' });
  });

  it('applies bounded transcription options and marks a truncated rubric page as doubtful', async () => {
    const requestBodies: Array<{ options?: { temperature?: number; num_predict?: number; stop?: string[]; repeat_penalty?: number }; messages?: Array<{ content?: string }> }> = [];
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestBodies.push(readCompletionRequest(String(init?.body)) as typeof requestBodies[number]);
      return requestBodies.length === 1 ? visionResponse('Exercice 1 — Membrane cellulaire.\n\n\n\n', 'length') : response();
    }) as unknown as typeof fetch;
    await importRubricImageWithAi(
      image('bareme.png'),
      { endpoint: 'http://localhost:11434', visionModel: 'qwen3-vl:4b', analysisModel: 'qwen3.5:4b', transcriptionTokenLimit: 4096, transcriptionRepeatPenalty: 1.1 },
      completionServer(fetchMock),
    );
    expect(requestBodies[0].options).toMatchObject({ temperature: 0, num_predict: 2048, stop: ['\n\n\n\n'] });
    expect(requestBodies[1].messages?.[0].content).toContain('LECTURE DOUTEUSE');
    expect(requestBodies[1].messages?.[0].content).toContain('Exercice 1 — Membrane cellulaire.');
    expect(requestBodies[1].messages?.[0].content).not.toMatch(/\\n{3,}/);
  });

  it('surfaces the compatible API validation message when rubric structuring is rejected', async () => {
    const progress: RubricImportProgress[] = [];
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(visionResponse())
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Unsupported parameter: 'max_tokens'" } }), {
        status: 422, headers: { 'Content-Type': 'application/json' },
      })) as unknown as typeof fetch;
    await expect(importRubricImageWithAi(
      image('bareme.png'),
      { endpoint: 'http://localhost:11434', visionModel: 'qwen3-vl:4b', analysisModel: 'qwen3.5:4b' },
      completionServer(fetchMock),
      (event) => progress.push(event),
    )).rejects.toThrow("HTTP 422 : Unsupported parameter: 'max_tokens'");

    const failedAnalysis = progress.find((event) => event.stage === 'error' && event.diagnosticRun?.kind === 'model');
    expect(failedAnalysis?.rawResponseStage).toBe('analysis');
    expect(failedAnalysis?.diagnosticRun).toMatchObject({
      kind: 'model',
      model: 'qwen3.5:4b',
      doneReason: 'http_422',
      error: "HTTP 422 : Unsupported parameter: 'max_tokens'",
    });
    expect(failedAnalysis?.diagnosticRun?.elapsedMs).toEqual(expect.any(Number));
  });

  it('keeps the original response visible when a missing title is recovered from the description', async () => {
    const progress: RubricImportProgress[] = [];
    const rawResponse = JSON.stringify({
      title: 'Barème de biologie',
      criteria: [{ title: '', description: 'Description présente', maxPoints: 2 }],
    });
    const fetchMock = vi.fn().mockResolvedValueOnce(visionResponse()).mockResolvedValueOnce(new Response(JSON.stringify({
      message: { content: rawResponse },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as unknown as typeof fetch;

    await expect(importRubricImageWithAi(
      image('bareme.png'),
      { endpoint: 'http://localhost:11434', visionModel: 'qwen3-vl:4b', analysisModel: 'qwen3.5:4b' },
      completionServer(fetchMock),
      (event) => progress.push(event),
    )).resolves.toMatchObject({ rubric: { criteria: [{ title: 'Description présente', maxPoints: 2 }] }, warnings: expect.any(Array) });

    expect(progress.find((event) => event.stage === 'parsing' && event.rawResponseStage === 'analysis')?.rawResponse).toBe(rawResponse);
  });

  it('keeps a non-JSON model response available for diagnosis', async () => {
    const progress: RubricImportProgress[] = [];
    const rawResponse = 'Je ne peux pas extraire ce barème.';
    const fetchMock = vi.fn().mockResolvedValueOnce(visionResponse()).mockResolvedValueOnce(new Response(JSON.stringify({
      message: { content: rawResponse },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as unknown as typeof fetch;

    await expect(importRubricImageWithAi(
      image('bareme.png'),
      { endpoint: 'http://localhost:11434', visionModel: 'qwen3-vl:4b', analysisModel: 'qwen3.5:4b' },
      completionServer(fetchMock),
      (event) => progress.push(event),
    )).rejects.toThrow('Aucun critère exploitable');

    expect(progress.find((event) => event.stage === 'parsing' && event.rawResponseStage === 'analysis')?.rawResponse).toBe(rawResponse);
  });

  it('sends hierarchy-aware instructions for extracting scoring criteria', async () => {
    const requestBodies: Array<{ model: string; format?: unknown; messages?: Array<{ content?: string; images?: string[] }> }> = [];
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestBodies.push(readCompletionRequest(String(init?.body)) as typeof requestBodies[number]);
      return requestBodies.length === 1 ? visionResponse() : response();
    }) as unknown as typeof fetch;

    await importRubricImageWithAi(
      image('bareme.png'),
      { endpoint: 'http://localhost:11434', visionModel: 'qwen3-vl:4b', analysisModel: 'qwen3.5:4b' },
      completionServer(fetchMock),
    );

    expect(requestBodies).toHaveLength(2);
    expect(requestBodies[0].model).toBe('qwen3-vl:4b');
    expect(requestBodies[0].messages?.[0].images).toEqual(['aGVsbG8=']);
    expect(requestBodies[0].format).toBeUndefined();
    expect(requestBodies[0].messages?.[0].content).toContain('Transcris ce qui est réellement visible');
    expect(requestBodies[1].model).toBe('qwen3.5:4b');
    expect(requestBodies[1].messages?.[0].images).toBeUndefined();
    expect(requestBodies[1].format).toBeDefined();
    const prompt = requestBodies[1].messages?.[0]?.content ?? '';
    expect(prompt).toContain('STRUCTURE :');
    expect(prompt).toContain('exercices, parties, questions, sous-questions, compétences et types d’exercice');
    expect(prompt).toContain('ne répartis jamais toi-même les points');
    expect(prompt).toContain('Distingue maximum de critère');
    expect(prompt).toContain('AUCUNE INVENTION');
    expect(prompt).toContain('Membrane cellulaire');
  });

  it.each([null, 8, 9])('imports a PDF rowspan with four nested marks, printed total %s', async (maxPoints) => {
    const subcriteria = ['a', 'b', 'c', 'd'].map(letter => ({
      title: `Élément ${letter}`, description: 'Attendu visible', maxPoints: 2, questionNumber: `1${letter}`,
    }));
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(visionResponse('Groupe Q1 (cellule fusionnée) | 1a | 2 points ; idem 1b, 1c, 1d.'))
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: { content: JSON.stringify({
        title: 'Barème synthétique',
        criteria: [{ title: 'Question principale', description: 'Question 1', questionNumber: '1', maxPoints, subcriteria }],
      }) } }))) as unknown as typeof fetch;
    const result = importRubricImageWithAi(image('modèle.pdf · page 1'),
      { endpoint: 'http://localhost:11434', visionModel: 'vision', analysisModel: 'analyse' }, completionServer(fetchMock));
    if (maxPoints === 9) {
      await expect(result).rejects.toThrow(/totalisent 8 point\(s\), au lieu de 9/);
    } else {
      await expect(result).resolves.toMatchObject({ rubric: {
        criteria: [{ questionNumber: '1', maxPoints: 8, subcriteria }],
      } });
      expect((await result).rubric.criteria).toHaveLength(1);
    }
    const callBodies = vi.mocked(fetchMock).mock.calls.map(([, request]) => readCompletionRequest(String(request?.body)));
    expect(callBodies[0].messages[0].content).toContain('cellule fusionnée');
    expect(callBodies[1].format.properties.criteria.items.properties.subcriteria.items.required).toContain('maxPoints');
  });

  it('requests bounded decimal strings from an OpenAI-compatible server and converts parent and child scores', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(
        'data: ' + JSON.stringify({ choices: [{ delta: { content: 'Partie A : 1,75 point. A1 : 0,75 ; A2 : 1.' }, finish_reason: 'stop' }] })
          + '\n\ndata: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } },
      ))
      .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: JSON.stringify({
        title: 'Barème synthétique',
        criteria: [{ title: 'Partie A', description: 'Partie', questionNumber: null, maxPoints: '1.75',
          subcriteria: [
            { title: 'Observer', description: 'Attendu 1', questionNumber: '1', maxPoints: '0,75' },
            { title: 'Expliquer', description: 'Attendu 2', questionNumber: '2', maxPoints: '1' },
          ] }],
      }) }, finish_reason: 'stop' }] })) as unknown as typeof fetch;
    const result = await importRubricImageWithAi(image('modèle.pdf · page 1'),
      { endpoint: 'http://localhost:1234', apiCompatible: true, visionModel: 'vision', analysisModel: 'analyse' }, completionServer(fetchMock));

    expect(result.rubric.criteria).toMatchObject([{ maxPoints: 1.75, subcriteria: [{ maxPoints: 0.75 }, { maxPoints: 1 }] }]);
    const body = JSON.parse(String(vi.mocked(fetchMock).mock.calls[1][1]?.body));
    const properties = body.response_format.json_schema.schema.properties.criteria.items.properties;
    const leaf = properties.subcriteria.items.properties.maxPoints;
    const pattern = new RegExp(leaf.pattern, 'u');
    expect(properties.maxPoints.anyOf).toEqual([leaf, { type: 'null' }]);
    expect(leaf.type).toBe('string');
    expect(['1', '0.75', '1.5'].every(value => pattern.test(value))).toBe(true);
    expect(pattern.test('1.' + '0'.repeat(500))).toBe(false);
    expect(body.messages[0].content).toContain('chaîne décimale courte');
    expect(body).not.toHaveProperty('max_tokens');
  });

  it.each(['length', 'stop'])('rejects a repeating decimal without applying a partial rubric (%s)', async (done_reason) => {
    const progress: RubricImportProgress[] = [];
    const repeated = '1.' + '0'.repeat(500);
    const raw = '{"title":"Test","criteria":[{"title":"Observer","description":"Attendu","maxPoints":1},{"title":"Justifier","description":"Attendu","maxPoints":' + repeated;
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(visionResponse())
      .mockResolvedValueOnce(Response.json({ message: { content: raw }, done_reason })) as unknown as typeof fetch;
    await expect(importRubricImageWithAi(image('barème.png'),
      { endpoint: 'http://localhost:11434', visionModel: 'vision', analysisModel: 'analyse' }, completionServer(fetchMock), event => progress.push(event),
    )).rejects.toThrow(/répété des zéros.*barème précédent est conservé/);
    expect(progress.at(-1)).toMatchObject({ stage: 'error', rawResponse: raw, diagnosticRun: { doneReason: 'invalid_decimal' } });
    expect(progress.some(event => event.stage === 'parsing' || event.stage === 'complete')).toBe(false);
  });

  it('keeps an explicit repeated group across pages when the non-thinking model returns flat rows', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(visionResponse('GROUPE_BARÈME | Analyse | 3 | 0,75'))
      .mockResolvedValueOnce(visionResponse('GROUPE_BARÈME | Analyse | 4 | 1,50'))
      .mockResolvedValueOnce(Response.json({ message: { content: JSON.stringify({
        title: 'Barème synthétique',
        criteria: [
          { title: 'Observer', description: 'Attendu A', questionNumber: '3', maxPoints: '0.75', subcriteria: [] },
          { title: 'Expliquer', description: 'Attendu B', questionNumber: '4', maxPoints: '1.5', subcriteria: [] },
        ],
      }) } })) as unknown as typeof fetch;
    const result = await importRubricImageWithAi(
      [image('modèle.pdf · page 1'), image('modèle.pdf · page 2')],
      { endpoint: 'http://localhost:11434', visionModel: 'vision', analysisModel: 'analyse', thinking: false }, completionServer(fetchMock),
    );
    expect(result.rubric.criteria).toHaveLength(1);
    expect(result.rubric.criteria[0]).toMatchObject({ title: 'Analyse', maxPoints: 2.25,
      subcriteria: [{ questionNumber: '3', maxPoints: 0.75 }, { questionNumber: '4', maxPoints: 1.5 }],
    });
    const body = readCompletionRequest(String(vi.mocked(fetchMock).mock.calls[2][1]?.body));
    expect(body.think).toBe(false);
    expect(body.messages[0].content).toContain('GROUPE_BARÈME | Analyse | 4 | 1,50');
  });

  it('marks an empty description for the teacher to complete', async () => {
    const rawResponse = JSON.stringify({
      title: 'Barème de biologie',
      criteria: [{ title: 'Membrane cellulaire', description: '   ', maxPoints: 2 }],
    });
    const fetchMock = vi.fn().mockResolvedValueOnce(visionResponse()).mockResolvedValueOnce(new Response(JSON.stringify({
      message: { content: rawResponse },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as unknown as typeof fetch;

    await expect(importRubricImageWithAi(
      image('bareme.png'),
      { endpoint: 'http://localhost:11434', visionModel: 'qwen3-vl:4b', analysisModel: 'qwen3.5:4b' },
      completionServer(fetchMock),
    )).resolves.toMatchObject({ rubric: { criteria: [{ title: 'Membrane cellulaire', description: 'À préciser par l’enseignant.', maxPoints: 2 }] } });
  });

  it('requires a configured analysis model and does not send images without one', async () => {
    const fetchMock = vi.fn() as unknown as typeof fetch;
    await expect(importRubricImageWithAi(
      image('bareme.png'),
      { endpoint: 'http://localhost:11434', visionModel: 'qwen3-vl:4b' },
      completionServer(fetchMock),
    )).rejects.toThrow('Choisissez un modèle d’analyse pour structurer le barème.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports progress for each page of a multi-page PDF', async () => {
    const progress: RubricImportProgress[] = [];
    const analysisResult = new Response(JSON.stringify({ message: { content: JSON.stringify({
      title: 'Barème de biologie',
      criteria: [
        { title: 'Exercice 1 — Critère 1', description: 'Attendu page 1', maxPoints: 2 },
        { title: 'Exercice 2 — Critère 2', description: 'Attendu page 2', maxPoints: 3 },
      ],
    }) } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(visionResponse('Page 1 : Exercice 1, critère 1, 2 points.'))
      .mockResolvedValueOnce(visionResponse('Page 2 : Exercice 2, critère 2, 3 points.'))
      .mockResolvedValueOnce(analysisResult)
      .mockResolvedValueOnce(analysisResult)
      .mockResolvedValueOnce(analysisResult) as unknown as typeof fetch;

    const result = await importRubricImageWithAi(
      [image('bareme.pdf · page 1'), image('bareme.pdf · page 2')],
      { endpoint: 'http://localhost:11434', visionModel: 'qwen3-vl:4b', analysisModel: 'qwen3.5:4b' },
      completionServer(fetchMock),
      (event) => progress.push(event),
    );

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.rubric.criteria).toHaveLength(2);
    expect(progress.some((event) => event.stage === 'page-complete' && event.page === 1 && event.totalPages === 2)).toBe(true);
    expect(progress.some((event) => event.stage === 'page-complete' && event.page === 2 && event.totalPages === 2)).toBe(true);
    const analysisCalls = (fetchMock as unknown as { mock: { calls: Array<[RequestInfo | URL, RequestInit?]> } }).mock.calls.slice(2);
    const analysisBodies = analysisCalls.map((call) => readCompletionRequest(String(call[1]?.body)) as { messages: Array<{ content: string; images?: string[] }> });
    expect(analysisBodies).toHaveLength(1);
    expect(analysisBodies[0].messages[0].content).toContain('<transcription_page_1>');
    expect(analysisBodies[0].messages[0].content).toContain('<transcription_page_2>');
    expect(analysisBodies.every((body) => body.messages[0].images === undefined)).toBe(true);
    expect(progress.at(-1)?.stage).toBe('complete');
  });
  it('uses the documented 2048-token output ceiling and rejects a response stopped by the token limit', async () => {
    const requestBodies: Array<{ options?: { num_predict?: number } }> = [];
    const progress: RubricImportProgress[] = [];
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestBodies.push(readCompletionRequest(String(init?.body)) as typeof requestBodies[number]);
      return requestBodies.length === 1
        ? visionResponse()
        : new Response(JSON.stringify({
            message: { content: '{"title":"Barème","criteria":[{"title":"Résultats","description":"Le tableau doit être' },
            done_reason: 'length',
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as unknown as typeof fetch;

    await expect(importRubricImageWithAi(
      image('bareme-dix-pages.pdf · page 1'),
      { endpoint: 'http://localhost:11434', visionModel: 'qwen3-vl:4b', analysisModel: 'qwen3.5:4b' },
      completionServer(fetchMock),
      (event) => progress.push(event),
    )).rejects.toThrow(/limite de génération du serveur IA a été atteinte/);

    expect(requestBodies[1].options?.num_predict).toBeUndefined();
    expect(progress.some((event) => event.stage === 'parsing')).toBe(false);
  });

  it.each([false, true])('lets a compatible server size long rubric responses and rejects truncation (%s)', async (serverTruncates) => {
    const criteria = Array.from({ length: 20 }, (_, index) => ({
      title: `Question ${index + 1}`,
      description: 'Vérifier la justification et la cohérence du résultat. '.repeat(5),
      maxPoints: 1,
    }));
    const analysisBodies: Array<Record<string, unknown>> = [];
    let page = 0;
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      if (body.stream) {
        const content = `Page ${++page} : ${'Section détaillée avec plusieurs attentes et points. '.repeat(42)}`;
        const event = (choice: Record<string, unknown>) => `data: ${JSON.stringify({ choices: [choice] })}\n\n`;
        return new Response(event({ delta: { content }, finish_reason: null }) + event({ delta: {}, finish_reason: 'stop' }) + 'data: [DONE]\n\n',
          { headers: { 'Content-Type': 'text/event-stream' } });
      }
      analysisBodies.push(body);
      const subset = analysisBodies.length === 1 ? criteria.slice(0, 10)
        : analysisBodies.length === 2 ? criteria.slice(10) : criteria;
      const truncated = serverTruncates || 'max_tokens' in body || 'max_completion_tokens' in body;
      const content = JSON.stringify({ title: 'Barème long', criteria: subset });
      return Response.json({
        choices: [{ message: { content: truncated ? content.slice(0, 450) : content }, finish_reason: truncated ? 'length' : 'stop' }],
        usage: { completion_tokens: truncated ? 768 : 1090 },
      });
    });
    const importRubric = importRubricImageWithAi(
      [image('bareme.pdf · page 1'), image('bareme.pdf · page 2')],
      { endpoint: 'http://localhost:1234', apiCompatible: true, visionModel: 'vision', analysisModel: 'analysis' },
      completionServer(fetchMock),
    );
    if (serverTruncates) {
      await expect(importRubric).rejects.toThrow(/limite de génération du serveur IA/);
      expect(analysisBodies).toHaveLength(1);
    } else {
      const result = await importRubric;
      expect(result.rubric.criteria.map(({ title, maxPoints }) => ({ title, maxPoints })))
        .toEqual(criteria.map(({ title, maxPoints }) => ({ title, maxPoints })));
      expect(analysisBodies).toHaveLength(3);
    }
    for (const body of analysisBodies) {
      expect(body).not.toHaveProperty('max_tokens');
      expect(body).not.toHaveProperty('max_completion_tokens');
      expect(body).toHaveProperty('response_format.type', 'json_schema');
    }
  });

  it('preserves the six mitosis rubric criteria and their pedagogical constraints', async () => {
    const pages = [
      `Titre : objectif du TP et méthode ; ne pas reprendre simplement le titre du TP. ${'Attendu complémentaire de la première page. '.repeat(120)}`,
      'Introduction : définir la mitose, ses rôles et ses phases ; objectif : estimer leur durée.',
      'Introduction : présenter la méthode et les hypothèses ; ne pas donner les durées en introduction.',
      'Introduction : ne pas répondre à la problématique dans cette partie.',
      'Matériel & Méthodes : échantillon, microscope, grossissement, nombre de cellules et formule ; pas un protocole.',
      'Résultats : comptage et durées dans un tableau titré et numéroté ; pas les calculs détaillés.',
      'Résultats : exemple de tableau avec prophase, métaphase, anaphase et télophase.',
      'Résultats : présenter les résultats sans les interpréter ; discuter les écarts ensuite.',
      'Discussion : comparer théorie et expérience, expliquer les biais de comptage et proposer des améliorations.',
      'Conclusion : objectif, méthode, durées chiffrées, critiques et perspectives.',
    ];
    const criteria = [
      { title: 'Titre', description: 'Exprime l’objectif scientifique du TP et la méthode utilisée ; ne se limite pas au nom du TP.', maxPoints: 1 },
      { title: 'Introduction', description: 'Définit la mitose, ses rôles et ses phases, présente la problématique, la méthode globale et les hypothèses. Ne donne pas directement les durées des phases.', maxPoints: 3 },
      { title: 'Matériel & Méthodes', description: 'Précise l’échantillon, le microscope, les paramètres d’observation, le nombre de cellules comptées et la formule de calcul. Ne décrit pas un protocole pas à pas.', maxPoints: 2 },
      { title: 'Résultats', description: 'Présente comptages et durées dans un tableau autonome, titré et numéroté, sans détailler les calculs ni interpréter les résultats.', maxPoints: 1 },
      { title: 'Discussion', description: 'Compare résultats expérimentaux et théoriques, explique les difficultés de différenciation et les biais de comptage, puis propose des améliorations.', maxPoints: 2 },
      { title: 'Conclusion', description: 'Rappelle brièvement objectif, méthode, durées chiffrées et critiques ; ouvre sur des perspectives comme davantage de réplicats ou une autre coloration.', maxPoints: 1 },
    ];
    const progress: RubricImportProgress[] = [];
    const analysisResponse = new Response(JSON.stringify({
      message: { content: JSON.stringify({ title: 'TP5 — Mitose', criteria }) },
      done_reason: 'stop',
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    let visionIndex = 0;
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = readCompletionRequest(String(init?.body)) as { stream?: boolean };
      if (body.stream) return visionResponse(pages[visionIndex++]);
      return analysisResponse.clone();
    }) as unknown as typeof fetch;

    const result = await importRubricImageWithAi(
      pages.map((_, index) => image(`mitose.pdf · page ${index + 1}`)),
      { endpoint: 'http://localhost:11434', visionModel: 'qwen3-vl:4b', analysisModel: 'qwen3.5:4b' },
      completionServer(fetchMock),
      (event) => progress.push(event),
    );

    expect(result.rubric.criteria.map((criterion) => criterion.title)).toEqual(criteria.map((criterion) => criterion.title));
    expect(result.rubric.criteria.reduce((sum, criterion) => sum + criterion.maxPoints, 0)).toBe(10);
    expect(result.rubric.criteria[1].description).toContain('Ne donne pas directement les durées');
    expect(result.rubric.criteria[2].description).toContain('pas à pas');
    expect(result.rubric.criteria[3].description).toContain('titré et numéroté');
    expect(result.rubric.criteria[4].description).toContain('biais de comptage');
    const calls = (fetchMock as unknown as { mock: { calls: Array<[RequestInfo | URL, RequestInit?]> } }).mock.calls;
    const analysisBodies = calls.slice(10).map((call) => readCompletionRequest(String(call[1]?.body)) as { options?: { num_predict?: number }; messages: Array<{ content: string }> });
    expect(calls).toHaveLength(13);
    expect(analysisBodies).toHaveLength(3);
    expect(analysisBodies.every(body => body.options?.num_predict === undefined)).toBe(true);
    for (let page = 1; page <= 10; page += 1) {
      expect(analysisBodies.slice(0, 2).some((body) => body.messages[0].content.includes(`<transcription_page_${page}>`))).toBe(true);
    }
    expect(progress.at(-1)?.stage).toBe('complete');
  });

});
