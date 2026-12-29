import { completionServer, readCompletionRequest } from '../../helpers/completionServer.ts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildStudentIdentityPrompt, buildTeacherAnnotationPrompt, createGradingProvider } from '../../../src/correction/adapters/ai/gradingProvider.ts';
import type { GradingModelSettings } from '../../../src/correction/ports/aiProvider.ts';

const settings: GradingModelSettings = {
  endpoint: 'http://localhost:11434',
  visionModel: 'qwen3.5:4b',
  analysisModel: 'qwen3.5:4b',
};

function streamResponse(content: string): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(JSON.stringify({ message: { content } }) + '\n'));
      controller.enqueue(new TextEncoder().encode(JSON.stringify({ done: true, done_reason: 'stop' }) + '\n'));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } });
}

describe('Generation deadlines', () => {
  afterEach(() => vi.useRealTimers());
  it('keeps a slow first generation alive after five minutes, then stops at twenty minutes with a clear reason', async () => {
    vi.useFakeTimers();
    let notifyRequestStarted!: () => void;
    const requestStarted = new Promise<void>((resolve) => { notifyRequestStarted = resolve; });
    let requestSignal: AbortSignal | undefined;
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestSignal = init?.signal ?? undefined;
      notifyRequestStarted();
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      });
    }) as unknown as typeof fetch;
    const provider = createGradingProvider({ endpoint: 'http://localhost:11434', visionModel: 'qwen3.5:4b' }, completionServer(fetchImpl));
    const grading = provider.generate({
      question: 'Transcrire la copie.',
      rubric: '{}',
      images: [{ base64: 'aW1hZ2U=', mimeType: 'image/png', fileName: 'page-1.png' }],
      visionOnly: true,
    });

    const timeout = expect(grading).rejects.toThrow(/première réponse après 20 minutes/);
    await requestStarted;
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
    expect(requestSignal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(15 * 60 * 1000);
    await timeout;
    expect(requestSignal?.aborted).toBe(true);
    expect(requestSignal?.reason).toMatchObject({ name: 'TimeoutError' });
    expect(String(requestSignal?.reason?.message)).toContain('barème');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('also guards a later generation in the same provider after model checks and a completed request', async () => {
    vi.useFakeTimers();
    let requestCount = 0;
    let nextRequestStarted!: () => void;
    const nextStarted = new Promise<void>((resolve) => { nextRequestStarted = resolve; });
    let secondSignal: AbortSignal | undefined;
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestCount += 1;
      if (requestCount === 1) return streamResponse('Première correction réussie.');
      secondSignal = init?.signal ?? undefined;
      nextRequestStarted();
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      });
    }) as unknown as typeof fetch;
    const provider = createGradingProvider({ endpoint: 'http://localhost:11434', visionModel: 'gemma4:12b' }, completionServer(fetchImpl));
    const request = {
      question: 'Analyser le dessin selon le barème.',
      rubric: '{}',
      images: [{ base64: 'aW1hZ2U=', mimeType: 'image/png', fileName: 'diagramme.png' }],
      visionOnly: true,
    };
    expect(await provider.generate(request)).toContain('Première correction réussie.');
    const grading = provider.generate(request);
    const timeout = expect(grading).rejects.toThrow('première réponse après 20 minutes');
    await nextStarted;
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(secondSignal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    await timeout;
    expect(secondSignal?.reason).toMatchObject({ name: 'TimeoutError' });
    expect(requestCount).toBe(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('accepts a first response arriving after eight minutes and a longer streaming phase', async () => {
    vi.useFakeTimers();
    let requestSignal: AbortSignal | null | undefined;
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestSignal = init?.signal;
      await new Promise<void>((resolve) => setTimeout(resolve, 8 * 60 * 1000));
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          setTimeout(() => {
            controller.enqueue(new TextEncoder().encode(JSON.stringify({ message: { content: 'Lecture terminée.' } }) + '\n'));
            controller.enqueue(new TextEncoder().encode(JSON.stringify({ done: true }) + '\n'));
            controller.close();
          }, 6 * 60 * 1000);
        },
      });
      return new Response(body, { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } });
    }) as unknown as typeof fetch;
    const provider = createGradingProvider({ endpoint: 'http://localhost:11434', visionModel: 'qwen3.5:4b' }, completionServer(fetchImpl));
    const grading = provider.generate({
      question: 'Transcrire la copie.',
      rubric: '{}',
      images: [{ base64: 'aW1hZ2U=', mimeType: 'image/png', fileName: 'page-1.png' }],
      visionOnly: true,
    });

    await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
    expect(requestSignal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(3 * 60 * 1000);
    expect(requestSignal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(6 * 60 * 1000);

    await expect(grading).resolves.toContain('Lecture terminée.');
    expect(requestSignal?.aborted).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

});

describe('Ollama incremental grading with teacher-defined subcriteria', () => {
  const rubric = {
    title: 'Cellule',
    criteria: [{
      id: 'diagram',
      title: 'Schéma',
      description: 'Identifier les structures',
      maxPoints: 3,
      subcriteria: [
        { id: 'membrane', title: 'Membrane', description: 'Contour', maxPoints: 2 },
        { id: 'nucleus', title: 'Noyau', description: 'Position', maxPoints: 1 },
      ],
    }],
  };

  const validCriterion = {
    criterionId: 'diagram',
    points: 2,
    rationale: 'Deux structures identifiées.',
    evidence: 'Membrane et noyau visibles',
    confidence: 'high',
    annotationSuggestion: '',
    subcriteria: [
      { subcriterionId: 'membrane', points: 1.5, evidence: 'Contour visible' },
      { subcriterionId: 'nucleus', points: 0.5, evidence: 'Noyau visible' },
    ],
  };

  it('uses the sum of evidenced subcriteria and constrains each subcriterion ID and maximum', async () => {
    let call = 0;
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      call += 1;
      const body = readCompletionRequest(String(init?.body));
      expect(body.format.required).toContain('subcriteria');
      expect(body.format.properties.subcriteria.minItems).toBe(2);
      expect(body.format.properties.subcriteria.maxItems).toBe(2);
      const alternatives = body.format.properties.subcriteria.items.anyOf;
      expect(alternatives).toHaveLength(2);
      expect(alternatives[0].properties.subcriterionId.enum).toEqual(['membrane']);
      expect(alternatives[0].properties.points.maximum).toBe(2);
      expect(alternatives[1].properties.subcriterionId.enum).toEqual(['nucleus']);
      expect(alternatives[1].properties.points.maximum).toBe(1);
      const invalid = { ...validCriterion, subcriteria: [
        { subcriterionId: 'membrane', points: 1, evidence: 'Contour visible' },
        { subcriterionId: 'nucleus', points: 0, evidence: 'Noyau visible' },
      ] };
      return streamResponse(JSON.stringify({ ...invalid, points: call === 1 ? 2 : 1 }));
    }) as unknown as typeof fetch;
    const provider = createGradingProvider({
      ...settings,
      criterionByCriterion: true,
      diagnosticStrategy: 'single',
    }, completionServer(fetchImpl));
    const result = await provider.generate({
      question: 'Évaluer le schéma.',
      rubric: JSON.stringify(rubric),
      transcription: 'Membrane et noyau visibles.',
    });
    expect(call).toBe(1);
    expect(JSON.parse(result).criteria[0].points).toBe(1);
  });

  it('still repairs a standalone incremental criterion with missing evidence', async () => {
    const standaloneRubric = {
      ...rubric,
      criteria: rubric.criteria.map(criterion => ({ ...criterion, subcriteria: [] })),
    };
    const standaloneResponse = { ...validCriterion, subcriteria: [] };
    let calls = 0;
    const fetchImpl = vi.fn(async () => {
      calls += 1;
      return streamResponse(JSON.stringify(calls === 1 ? { ...standaloneResponse, evidence: '' } : standaloneResponse));
    }) as unknown as typeof fetch;
    const provider = createGradingProvider({ ...settings, criterionByCriterion: true }, completionServer(fetchImpl));
    const result = await provider.generate({
      question: 'Évaluer le schéma.',
      rubric: JSON.stringify(standaloneRubric),
      transcription: 'Membrane et noyau visibles.',
    });
    expect(calls).toBe(2);
    expect(JSON.parse(result).criteria[0].evidence).toBe('Membrane et noyau visibles');
  });

  it('accepts a negative malus explicitly defined by the professor and applies decimal precision', async () => {
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = readCompletionRequest(String(init?.body));
      expect(body.format.properties.points).toMatchObject({ minimum: -2, maximum: 0 });
      return streamResponse(JSON.stringify({
        criterionId: 'malus', points: -1.234, evidence: 'Pénalité du barème confirmée', rationale: 'Malus prévu.', confidence: 'high',
      }));
    }) as unknown as typeof fetch;
    const provider = createGradingProvider({ ...settings, criterionByCriterion: true }, completionServer(fetchImpl));
    const result = JSON.parse(await provider.generate({
      question: 'Applique uniquement les points explicitement prévus.',
      rubric: JSON.stringify({ title: 'Biologie', criteria: [{ id: 'malus', title: 'Malus', description: 'Pénalité explicite', maxPoints: -2 }] }),
      transcription: 'Réponse contenant l’élément pénalisé.',
    }));
    expect(result.criteria[0].points).toBe(-1.234);
    expect(result.finalScore).toBe(-1.234);
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it('constrains subcriteria in the complete-grading schema as well as incremental grading', async () => {
    let requestSchema: Record<string, any> | undefined;
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = readCompletionRequest(String(init?.body));
      requestSchema = body.format;
      return streamResponse(JSON.stringify({
        summary: 'Proposition.',
        criteria: [validCriterion],
        questionsForTeacher: [],
        finalScore: 2,
      }));
    }) as unknown as typeof fetch;
    const provider = createGradingProvider({
      ...settings,
      criterionByCriterion: false,
      diagnosticStrategy: 'single',
    }, completionServer(fetchImpl));
    await provider.generate({
      question: 'Évaluer le schéma.',
      rubric: JSON.stringify(rubric),
      transcription: 'Membrane et noyau visibles.',
    });
    const criterionSchemas = requestSchema?.properties?.criteria?.items?.anyOf;
    expect(criterionSchemas).toHaveLength(1);
    expect(criterionSchemas[0].required).toContain('subcriteria');
    expect(criterionSchemas[0].properties.subcriteria.minItems).toBe(2);
    expect(criterionSchemas[0].properties.subcriteria.maxItems).toBe(2);
    expect(criterionSchemas[0].properties.subcriteria.items.anyOf[0].properties.subcriterionId.enum).toEqual(['membrane']);
    expect(criterionSchemas[0].properties.subcriteria.items.anyOf[0].properties.points.maximum).toBe(2);
  });

  it('repairs a syntactically valid whole-rubric JSON with incomplete pedagogical evidence', async () => {
    const invalid = { summary: '', criteria: [{ ...validCriterion, evidence: '' }], questionsForTeacher: [], finalScore: 2 };
    const valid = { ...invalid, criteria: [validCriterion] };
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(streamResponse(JSON.stringify(invalid)))
      .mockResolvedValueOnce(streamResponse(JSON.stringify(valid)));
    const provider = createGradingProvider({ ...settings, criterionByCriterion: false, diagnosticStrategy: 'single' }, completionServer(fetchImpl));
    const output = await provider.generate({
      question: 'Évaluer le schéma.',
      rubric: JSON.stringify(rubric),
      transcription: 'Membrane et noyau visibles.',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(JSON.parse(output).criteria[0].evidence).toBe(validCriterion.evidence);
    expect(readCompletionRequest(String(fetchImpl.mock.calls[1][1]?.body)).messages[0].content).toContain('Réponse précédente à réparer');
  });

  it('retries when an incremental response omits a configured subcriterion', async () => {
    let call = 0;
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL) => {
      call += 1;
      const missing = { ...validCriterion, subcriteria: [validCriterion.subcriteria[0]] };
      return streamResponse(JSON.stringify(call === 1 ? missing : validCriterion));
    }) as unknown as typeof fetch;
    const provider = createGradingProvider({
      ...settings,
      criterionByCriterion: true,
      diagnosticStrategy: 'single',
    }, completionServer(fetchImpl));
    const result = await provider.generate({
      question: 'Évaluer le schéma.',
      rubric: JSON.stringify(rubric),
      transcription: 'Membrane et noyau visibles.',
    });
    expect(call).toBe(2);
    expect(JSON.parse(result).criteria[0].subcriteria).toHaveLength(2);
  });
});

describe('JSON prompt output contracts', () => {
  it('places the identity JSON contract last and uses a neutral example', () => {
    const prompt = buildStudentIdentityPrompt();
    expect(prompt.split('\n\n').at(-1)).toContain('FORMAT DE SORTIE');
    expect(prompt.split('\n\n').at(-1)).toContain('{"firstName":null,"lastName":null,"studentNumber":null,"confidence":"low"}');
  });

  it('reads the reference subject alone without OCR or grading of the student copy', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(streamResponse('Question 1 : mitose.'));
    const provider = createGradingProvider(settings, completionServer(fetchImpl));
    const image = { base64: 'c3VqZXQ=', mimeType: 'image/png', fileName: 'sujet.png' };
    const result = await provider.generate({
      question: 'Transcrire le sujet',
      rubric: '{}',
      images: [image],
      subjectImages: [image],
      subjectOnly: true,
      visionOnly: true,
    });
    expect(result).toContain('Question 1 : mitose.');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('refuses to score when teacher-annotation detection fails', async () => {
    let calls = 0;
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => {
      calls += 1;
      if (calls === 1) return streamResponse('Réponse étudiante manuscrite.');
      throw new Error('Détecteur indisponible');
    });
    const provider = createGradingProvider(settings, completionServer(fetchImpl));
    await expect(provider.generate({
      question: 'Corrige la réponse.',
      rubric: JSON.stringify({ title: 'Mitose', criteria: [{ id: 'k', title: 'Biologie', description: '', maxPoints: 2 }] }),
      images: [{ base64: 'Y29waWU=', mimeType: 'image/png', fileName: 'copie.png' }],
      detectTeacherAnnotations: true,
    })).rejects.toThrow(/Détection des annotations non effectuée/);
    expect(calls).toBe(2);
  });

  it('places the annotation JSON contract after the initial transcription data', () => {
    const prompt = buildTeacherAnnotationPrompt('Réponse de l’étudiant.');
    expect(prompt.indexOf('TRANSCRIPTION INITIALE')).toBeLessThan(prompt.lastIndexOf('FORMAT DE SORTIE'));
    expect(prompt.split('\n\n').at(-1)).toContain('FORMAT DE SORTIE');
    expect(prompt.split('\n\n').at(-1)).toContain('{"studentTranscription":"Texte étudiant.","annotations":[]}');
  });
});

describe('Ollama authoritative timings', () => {
  it('propagates completed total_duration into the diagnostic without replacing elapsed time', async () => {
    let observedDuration: number | undefined;
    let observedElapsed: number | undefined;
    const provider = createGradingProvider({ endpoint: 'http://localhost:11434', visionModel: 'qwen3.5:4b' },
      completionServer(vi.fn(async () => new Response(
        JSON.stringify({ message: { content: 'Cellule identifiée.' } }) + '\n' +
        JSON.stringify({ done: true, done_reason: 'stop', total_duration: 81_920_000_000, load_duration: 4_617_131_548 }) + '\n',
        { status: 200, headers: { 'content-type': 'application/x-ndjson' } },
      )) as unknown as typeof fetch));
    await provider.generate({
      question: 'Transcrire', rubric: '{}', visionOnly: true,
      images: [{ base64: 'aW1hZ2U=', mimeType: 'image/png' }],
    }, undefined, undefined, undefined, (run) => { observedDuration = run.providerDurationMs; observedElapsed = run.elapsedMs; });
    expect(observedDuration).toBeUndefined();
    expect(typeof observedElapsed).toBe('number');
    expect(observedElapsed).toBeGreaterThanOrEqual(0);
  });
});
