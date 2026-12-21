import { describe, expect, it } from 'vitest';
import { buildObservabilityModelMetrics, buildObservabilitySummary, extractObservabilityPromptMessages, getObservabilityStage, toModelEvaluationObservabilityTraces, toDiagramLabObservabilityTraces, toBlindGraphObservabilityTrace, type ObservabilityTrace } from '../src/shell/domain/observability.ts';

const traces: ObservabilityTrace[] = [
  {
    id: 'trace-1',
    completedAt: '2026-10-30T08:00:00.000Z',
    visionModel: 'vision-a',
    analysisModel: 'analysis-a',
    totalSeconds: 120,
    readingSeconds: 40,
    analysisSeconds: 80,
    outcome: 'success',
    modelScore: 14,
    pageCount: 2,
    diagnosticRuns: [
      { model: 'vision-a', kind: 'vision', elapsedMs: 40000, promptTokens: 100, generatedTokens: 200 },
      { model: 'analysis-a', kind: 'model', elapsedMs: 80000, promptTokens: 300, generatedTokens: 400 },
    ],
  },
  {
    id: 'trace-2',
    completedAt: '2026-10-30T09:00:00.000Z',
    visionModel: 'vision-a',
    analysisModel: 'analysis-b',
    totalSeconds: 60,
    readingSeconds: null,
    analysisSeconds: 60,
    outcome: 'error',
    modelScore: null,
    pageCount: 1,
    diagnosticRuns: [{ model: 'analysis-b', stage: 'analysis', elapsedMs: 60000 }],
  },
];

describe('observability prompt extraction', () => {
  it('separates system and user prompts across every recorded retry without exposing image parts', () => {
    const payload = JSON.stringify({
      attempts: [
        { messages: [
          { role: 'system', content: 'SYSTEM PROMPT ENVOYÉ' },
          { role: 'user', content: [{ type: 'text', text: 'USER PROMPT ENVOYÉ' }, { type: 'image_url', image_url: { url: '[IMAGE REDACTED]' } }] },
        ] },
        { messages: [{ role: 'developer', content: 'DEVELOPER PROMPT RETRY' }, { role: 'user', content: 'USER PROMPT RETRY' }] },
      ],
    });
    expect(extractObservabilityPromptMessages(payload)).toEqual([
      { attempt: 1, role: 'system', content: 'SYSTEM PROMPT ENVOYÉ' },
      { attempt: 1, role: 'user', content: 'USER PROMPT ENVOYÉ' },
      { attempt: 2, role: 'developer', content: 'DEVELOPER PROMPT RETRY' },
      { attempt: 2, role: 'user', content: 'USER PROMPT RETRY' },
    ]);
  });

  it('returns no prompt messages for missing or malformed payloads', () => {
    expect(extractObservabilityPromptMessages()).toEqual([]);
    expect(extractObservabilityPromptMessages('{invalid')).toEqual([]);
  });
});

describe('local observability metrics', () => {
  it('counts failed rubric-import model calls as visible analysis spans', () => {
    const rubricImportTrace: ObservabilityTrace = {
      id: 'rubric-import-1',
      source: 'rubric-import',
      completedAt: '2026-10-30T22:55:00.000Z',
      visionModel: 'qwen3-vl:4b',
      analysisModel: 'qwen3.5:4b',
      totalSeconds: 12,
      readingSeconds: 10,
      analysisSeconds: 2,
      outcome: 'error',
      modelScore: null,
      pageCount: 10,
      assignmentTitle: 'TP5 Mitose',
      diagnosticRuns: [{
        kind: 'model',
        stage: 'analysis',
        model: 'qwen3.5:4b',
        elapsedMs: 2000,
        raw: "Unsupported parameter: 'max_tokens'",
        error: "HTTP 422 : Unsupported parameter: 'max_tokens'",
        doneReason: 'http_422',
      }],
    };
    expect(buildObservabilitySummary([rubricImportTrace])).toMatchObject({ traceCount: 1, errorCount: 1, totalCalls: 1 });
    expect(buildObservabilityModelMetrics([rubricImportTrace])).toMatchObject([
      expect.objectContaining({ model: 'qwen3.5:4b', stage: 'analysis', calls: 1, elapsedMs: 2000 }),
    ]);
    expect(rubricImportTrace.diagnosticRuns?.[0]).toMatchObject({ error: expect.stringContaining('HTTP 422'), doneReason: 'http_422' });
  });

  it('normalizes the model stage without depending on provider internals', () => {
    expect(getObservabilityStage({ model: 'vision-a', kind: 'vision', elapsedMs: 1 })).toBe('reading');
    expect(getObservabilityStage({ model: 'arbiter', kind: 'arbitrator', elapsedMs: 1 })).toBe('arbitration');
    expect(getObservabilityStage({ model: 'unknown', elapsedMs: 1 })).toBe('other');
  });

  it('aggregates calls and token usage by model and stage', () => {
    const metrics = buildObservabilityModelMetrics(traces);
    expect(metrics).toHaveLength(3);
    expect(metrics.find((item) => item.model === 'analysis-a')).toMatchObject({
      calls: 1, elapsedMs: 80000, measuredCalls: 1, promptTokens: 300, generatedTokens: 400, totalTokens: 700,
    });
    expect(metrics.find((item) => item.model === 'analysis-b')?.measuredCalls).toBe(0);
  });

  it('keeps missing metrics distinct from zero and computes reliable averages', () => {
    expect(buildObservabilitySummary(traces)).toMatchObject({
      traceCount: 2,
      successCount: 1,
      errorCount: 1,
      successRatePercent: 50,
      averageDurationSeconds: 90,
      averageReadingSeconds: 40,
      averageAnalysisSeconds: 70,
      measuredCalls: 2,
      totalCalls: 3,
      totalTokens: 1000,
      modelsObserved: 3,
      scoredTraces: 1,
      averageProposedScore: 14,
    });
    expect(buildObservabilitySummary([]).totalTokens).toBeNull();
    expect(buildObservabilitySummary([]).successRatePercent).toBeNull();
  });
  it('aggregates teacher review metrics and prompt word-limit overruns', () => {
    const trace: ObservabilityTrace = {
      ...traces[0],
      id: 'review-metrics',
      reviewMetrics: {
        criterionCount: 5,
        criteriaToReviewCount: 2,
        groupConfirmedCount: 3,
        groupConfirmedThenModifiedCount: 1,
        visibleWordCount: 48,
        groupConfirmedCriterionIds: ['a', 'b', 'c'],
        groupModifiedCriterionIds: ['b'],
        wordLimits: {
          rationale: { checked: 5, exceeded: 1 },
          evidence: { checked: 5, exceeded: 2 },
          annotationSuggestion: { checked: 3, exceeded: 0 },
        },
      },
    };
    expect(buildObservabilitySummary([trace])).toMatchObject({
      reviewedCriteriaCount: 5,
      criteriaToReviewCount: 2,
      groupConfirmedCount: 3,
      groupConfirmedThenModifiedCount: 1,
      groupModificationRatePercent: 33,
      visibleWordCount: 48,
      wordLimitCheckedCount: 13,
      wordLimitExceededCount: 3,
      wordLimitExceededRatePercent: 23,
    });
  });

  it('converts saved model evaluation results into one privacy-safe trace per profile', () => {
    const evaluations = toModelEvaluationObservabilityTraces([{
      id: 'evaluation-1',
      completedAt: '2026-10-30T10:00:00.000Z',
      assignmentId: 'assignment-1',
      assignmentTitle: 'Biologie cellulaire',
      question: 'Question privée',
      rubricSnapshot: { title: 'Barème', criteria: [] },
      correctionMode: 'integrated',
      images: [{ base64: 'PRIVATE_IMAGE', mimeType: 'image/jpeg' }],
      subjectImages: [],
      subjectTranscription: null,
      configurations: [
        { id: 'profile-qwen', name: 'Profil Qwen', endpoint: 'http://localhost:11434', visionModel: 'qwen3.5:4b', analysisModel: 'qwen3.5:4b', thinking: false },
        { id: 'profile-gemma', name: 'Profil Gemma', endpoint: 'http://localhost:11434', visionModel: 'gemma3:4b', analysisModel: 'gemma3:4b', thinking: false },
      ],
      results: [
        { profileId: 'profile-qwen', profileName: 'Qwen local', elapsedMs: 90000, readingMs: 30000, analysisMs: 60000, readingTokens: 120, analysisTokens: 340, tokens: 460, status: 'success', transcription: 'PRIVATE_TRANSCRIPTION', raw: 'PRIVATE_MODEL_OUTPUT', score: 15, proposal: null,
          diagnosticRuns: [
            { kind: 'vision' as const, stage: 'reading' as const, model: 'qwen3.5:4b', elapsedMs: 30000, raw: '', totalTokens: 120, promptId: 'vision.copy-transcription', promptVersion: 1 },
            { kind: 'model' as const, stage: 'analysis' as const, model: 'qwen3.5:4b', elapsedMs: 60000, raw: '', totalTokens: 340, promptId: 'grading.incremental', promptVersion: 1 },
          ] },
        { profileId: 'profile-gemma', profileName: 'Gemma local', elapsedMs: 110000, readingMs: 40000, analysisMs: 70000, readingTokens: null, analysisTokens: null, tokens: null, status: 'failed', transcription: '', raw: '', score: null, proposal: null },
      ],
      stage: 'integrated',
    }]);

    expect(evaluations).toHaveLength(2);
    expect(evaluations[0]).toMatchObject({
      id: 'evaluation-1::profile-qwen',
      source: 'model-evaluation',
      evaluationProfileName: 'Qwen local',
      visionModel: 'qwen3.5:4b',
      analysisModel: 'qwen3.5:4b',
      totalSeconds: 90,
      readingSeconds: 30,
      analysisSeconds: 60,
      outcome: 'success',
      modelScore: 15,
      diagnosticRuns: [
        { model: 'qwen3.5:4b', stage: 'reading', elapsedMs: 30000, totalTokens: 120 },
        { model: 'qwen3.5:4b', stage: 'analysis', elapsedMs: 60000, totalTokens: 340 },
      ],
    });
    expect(evaluations[0].diagnosticRuns?.map((run) => [run.promptId, run.promptVersion])).toEqual([
      ['vision.copy-transcription', 1], ['grading.incremental', 1],
    ]);
    expect(evaluations[1]).toMatchObject({ outcome: 'error', evaluationProfileName: 'Gemma local' });
    expect(JSON.stringify(evaluations)).not.toContain('PRIVATE_IMAGE');
    expect(JSON.stringify(evaluations)).not.toContain('PRIVATE_TRANSCRIPTION');
    expect(JSON.stringify(evaluations)).not.toContain('PRIVATE_MODEL_OUTPUT');
  });

  it('preserves the actual request and raw response for each saved evaluation call', () => {
    const prompt = 'PROMPT LOCAL AVEC CONSIGNE';
    const response = '{"criteria":[]}';
    const [trace] = toModelEvaluationObservabilityTraces([{
      id: 'evaluation-detail', completedAt: '2026-10-30T10:00:00.000Z', assignmentId: 'a', assignmentTitle: 'Biologie',
      question: '', rubricSnapshot: { title: 'Barème', criteria: [] }, correctionMode: 'integrated', images: [], subjectImages: [], subjectTranscription: null,
      configurations: [{ id: 'p', name: 'Profil', endpoint: 'http://localhost:11434', visionModel: 'vision', analysisModel: 'analysis', thinking: false }],
      results: [{
        profileId: 'p', profileName: 'Profil', elapsedMs: 1000, readingMs: 400, analysisMs: 600, tokens: null, status: 'success', transcription: '', raw: response, score: 12, proposal: null,
        diagnosticRuns: [{ kind: 'model', stage: 'analysis', model: 'analysis', elapsedMs: 600, requestPrompt: prompt, requestPayload: 'SANITIZED_REQUEST_JSON', requestMetadata: { provider: 'openai-compatible', endpoint: 'https://api.example', stream: true, think: false, format: 'json', imageCount: 0, keepAlive: 0, options: { contextTokens: 8192, generationTokenLimit: 2048, temperature: 0, frequencyPenalty: 0 } }, raw: response, error: 'Connexion interrompue après le premier fragment.' }],
      }],
    }]);
    expect(trace.diagnosticRuns?.[0]).toMatchObject({ requestPrompt: prompt, raw: response, error: 'Connexion interrompue après le premier fragment.', requestMetadata: { provider: 'openai-compatible', endpoint: 'https://api.example', imageCount: 0, format: 'json', options: { contextTokens: 8192, temperature: 0, frequencyPenalty: 0 } }, requestPayload: 'SANITIZED_REQUEST_JSON' });
  });

  it('keeps stage-only model evaluations scoped to the stage that was actually measured', () => {
    const [vision] = toModelEvaluationObservabilityTraces([{
      id: 'evaluation-vision',
      completedAt: '2026-10-30T10:00:00.000Z',
      assignmentId: 'assignment-1',
      assignmentTitle: 'Biologie',
      question: '',
      rubricSnapshot: { title: 'Barème', criteria: [] },
      correctionMode: 'integrated',
      images: [],
      subjectImages: [],
      subjectTranscription: null,
      configurations: [{ id: 'vision-profile', name: 'Vision', endpoint: 'http://localhost:11434', visionModel: 'qwen-vl', analysisModel: '', thinking: false }],
      results: [{ profileId: 'vision-profile', profileName: 'Vision seule', elapsedMs: 12000, readingMs: 12000, analysisMs: 0, tokens: null, status: 'success', transcription: '', raw: '', score: null, proposal: null }],
      stage: 'vision',
    }]);
    expect(vision).toMatchObject({ visionModel: 'qwen-vl', analysisModel: '', readingSeconds: 12, analysisSeconds: null });
    expect(vision.diagnosticRuns).toHaveLength(1);
    expect(vision.diagnosticRuns?.[0]).toMatchObject({ model: 'qwen-vl', stage: 'reading' });
  });

});


describe('scientific diagram laboratory observability', () => {
  it('retains failed image-to-generative calls and validation errors with a navigable case label', () => {
    const record = {
      id: 'evaluation-diagram-C', completedAt: '2026-11-11T17:38:42.000Z',
      assignmentId: 'assignment-private', assignmentTitle: 'Devoir privé',
      question: 'PRIVATE_QUESTION', rubricSnapshot: { title: 'Privé', criteria: [] },
      correctionMode: 'integrated' as const,
      images: [{ mimeType: 'image/png', base64: 'PRIVATE_IMAGE_BYTES' }],
      subjectImages: [], subjectTranscription: null,
      configurations: [{ id: 'qwen', name: 'Qwen 4B', endpoint: 'http://localhost:11434',
        visionModel: 'qwen3.5:4b', analysisModel: 'qwen3.5:4b', thinking: false }],
      stage: 'integrated' as const,
      results: [{
        profileId: 'qwen', profileName: 'Qwen 4B', elapsedMs: 391024,
        readingMs: 0, analysisMs: 390954, tokens: 1979,
        status: 'failed' as const, transcription: 'PRIVATE_TRANSCRIPTION',
        raw: 'PRIVATE_UNPARSED_RESULT', score: null, proposal: null,
        error: 'Évaluation du schéma inexploitable après réparation : [diagram-output:invalid-points] : drawing.subcriteria.drawing-page.points attend un nombre entre 0 et 0.66 (reçu : -1).',
        diagnosticRuns: [
          { kind: 'model' as const, stage: 'analysis' as const, model: 'qwen3.5:4b',
            elapsedMs: 228590, promptId: 'diagram.direct-grading', raw: '{"criteria":{}}',
            requestPayload: '{"attempts":[{"messages":[{"role":"user","content":"BARÈME, pas de pixels","images":["[IMAGE REDACTED]"]}]}]}', doneReason: 'stop' },
          { kind: 'model' as const, stage: 'analysis' as const, model: 'qwen3.5:4b',
            elapsedMs: 162310, promptId: 'diagram.direct-repair', raw: '{"criteria":{"drawing":{"points":-1}}}',
            doneReason: 'stop' },
        ],
      }],
    };
    const [trace] = toDiagramLabObservabilityTraces(record, {
      caseId: 'C', repetition: 1, imageCount: 1, methodLabel: 'Image → génératif direct',
    });
    expect(trace).toMatchObject({
      source: 'scientific-diagram', evaluationProfileName: 'Qwen 4B',
      outcome: 'error', pageCount: 1,
      assignmentTitle: 'Schéma C · passage 1 · Image → génératif direct',
      executionError: expect.stringContaining('drawing.subcriteria.drawing-page.points'),
      diagnosticRuns: [{ promptId: 'diagram.direct-grading' }, { promptId: 'diagram.direct-repair' }],
    });
    expect(buildObservabilitySummary([trace!])).toMatchObject({ errorCount: 1, totalCalls: 2 });
    const text = JSON.stringify(trace);
    expect(text).not.toContain('PRIVATE_IMAGE_BYTES');
    expect(text).not.toContain('PRIVATE_QUESTION');
    expect(text).not.toContain('PRIVATE_TRANSCRIPTION');
    expect(text).not.toContain('PRIVATE_UNPARSED_RESULT');
  });

  it('records successful zero-point cases as scores, not missing results', () => {
    const record = {
      id: 'evaluation-C-success', completedAt: '2026-11-11T18:00:00.000Z',
      assignmentId: 'a', assignmentTitle: 'B', question: '', rubricSnapshot: { title: 'B', criteria: [] },
      correctionMode: 'integrated' as const, images: [], subjectImages: [], subjectTranscription: null,
      configurations: [{ id: 'p', name: 'Qwen', endpoint: 'http://localhost:11434',
        visionModel: 'qwen3.5:4b', analysisModel: 'qwen3.5:4b', thinking: false }],
      results: [{ profileId: 'p', profileName: 'Qwen', elapsedMs: 1500, readingMs: 700, analysisMs: 800,
        tokens: 100, status: 'success' as const, transcription: '', raw: '', score: 0, proposal: null }],
    };
    const [trace] = toDiagramLabObservabilityTraces(record, {
      caseId: 'C', repetition: 2, imageCount: 1, methodLabel: 'Vision puis analyse',
    });
    expect(trace).toMatchObject({ source: 'scientific-diagram', outcome: 'success', modelScore: 0,
      pageCount: 1, assignmentTitle: 'Schéma C · passage 2 · Vision puis analyse' });
  });

  it('captures blind graph response diagnostics as local vision spans without pixels', () => {
    const trace = toBlindGraphObservabilityTrace({
      caseId: 'S1', repetition: 1, profileId: 'qwen', profileName: 'Qwen',
      model: 'qwen3.5:4b', zoom: false, promptVariant: 'baseline',
      provider: 'openai-compatible', remote: false,
      status: 'failed', durationMs: 3500, observations: {},
      arrowCount: 0, containmentCount: 0, errorCategory: 'invalid-output',
      diagnostic: { rawResponse: '{"arrows":[]}', rawResponseTruncated: false,
        doneReason: 'stop', outputTokens: 54, validationError: 'Graphe visuel non conforme' },
    }, '2026-11-11T18:00:00.000Z');
    expect(trace).toMatchObject({
      source: 'scientific-diagram', outcome: 'error', visionModel: 'qwen3.5:4b',
      assignmentTitle: 'Graphe de relations · schéma S1 · passage 1',
      executionError: 'Graphe visuel non conforme',
      diagnosticRuns: [{ stage: 'reading', generatedTokens: 54, raw: '{"arrows":[]}' }],
    });
  });
});
