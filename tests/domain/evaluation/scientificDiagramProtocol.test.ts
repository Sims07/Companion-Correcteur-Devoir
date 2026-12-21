import { describe, expect, it } from 'vitest';
import type { AiModelProfile } from '../../../src/shared/domain/aiModelProfiles.ts';
import type { ModelEvaluationRecord, ModelEvaluationResultSnapshot } from '../../../src/evaluation/domain/modelEvaluation.ts';
import { defaultAiModelConfiguration } from '../../../src/shared/domain/aiModelProfiles.ts';
import {
  buildScientificDiagramProtocolReport,
  availableDiagramMethods,
  selectDiagramMethods,
  respectsDiagramProfileThinking,
  diagramResumeMethod,
  diagramMethodIssue,
  diagramAnalysisDiagnostics,
  diagramFailureCategory,
  diagramObservations,
  diagramProtocolProfileIssue,
  diagramTargetKey,
  usesDirectDiagramVision,
} from '../../../src/evaluation/domain/scientificDiagramProtocol.ts';
import { SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC } from '../../../src/correction/domain/scientificDiagramRubric.ts';

const profile = (analysisModel: string, method: 'generative' | 'decision' | 'visual-decision' = 'decision'): AiModelProfile => ({
  id: 'candidate', name: 'Candidat', mode: 'single', updatedAt: '2026-11-07T00:00:00Z',
  configuration: { ...defaultAiModelConfiguration, endpoint: 'http://localhost:1234/api/v1/chat',
    analysisModel, visionModel: 'qwen3.5:4b', correctionMethod: method },
});
const result = (status: 'success' | 'failed' = 'success'): ModelEvaluationResultSnapshot => ({
  profileId: 'candidate', profileName: 'Candidat', elapsedMs: 2500, readingMs: 0, analysisMs: 2500,
  tokens: 12, status, transcription: '', raw: 'PRIVATE_RAW', score: null,
  proposal: null, directVisualDecision: true,
  diagnosticRuns: [{
    kind: 'model', stage: 'analysis', model: 'd1:3b', promptId: 'decision.system-one-visual',
    requestMetadata: { provider: 'openai-compatible', endpoint: 'https://SECRET_SERVER',
      stream: false, think: false, imageCount: 1, keepAlive: 0,
      options: { contextTokens: 2048, generationTokenLimit: 0 } },
    requestPayload: 'PRIVATE_BASE64_IMAGE',
    raw: JSON.stringify({ answers: {
      criterion_1_expected_1: { choice: 'present', probabilities: { present: 0.9 } },
      criterion_1_expected_2: { choice: 'absent', probabilities: { absent: 0.8 } },
    } }), elapsedMs: 2500, requestPrompt: 'PRIVATE_PROMPT',
  }],
});
function record(one: ModelEvaluationResultSnapshot = result()): ModelEvaluationRecord {
  return {
    id: 'diagram-1', completedAt: '2026-11-07T12:00:00Z',
    assignmentId: 'diagram', assignmentTitle: 'Dessin', question: 'Décrire',
    rubricSnapshot: SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC, correctionMode: 'integrated',
    images: [{ mimeType: 'image/png', base64: 'PRIVATE_BASE64_IMAGE' }],
    subjectImages: [], subjectTranscription: null,
    configurations: [{
      id: 'candidate', name: 'Candidat', endpoint: 'https://SECRET_SERVER', apiKey: 'PRIVATE_API_KEY',
      visionModel: 'qwen3.5:4b', analysisModel: 'd1:3b', thinking: false,
      correctionMethod: 'decision', directVisualDecision: true,
    }],
    results: [one], stage: 'integrated',
  };
}

describe('protocole de schémas scientifiques', () => {
  it('réserve la décision image native à D1/D3 et n’invente pas de vision TEV1', () => {
    expect(usesDirectDiagramVision(profile('d1:3b'))).toBe(true);
    expect(usesDirectDiagramVision(profile('d3:4b'))).toBe(true);
    expect(usesDirectDiagramVision(profile('clef-flash', 'visual-decision'))).toBe(true);
    expect(usesDirectDiagramVision(profile('tev1:4b', 'visual-decision'))).toBe(false);
    expect(diagramProtocolProfileIssue(profile('tev1:4b', 'visual-decision'))).toContain('TEV1');
    expect(usesDirectDiagramVision(profile('tev1:4b'))).toBe(false);
    expect(usesDirectDiagramVision(profile('qwen3.5:4b', 'generative'))).toBe(false);
    expect(diagramProtocolProfileIssue({ ...profile('tev1:4b'),
      configuration: { ...profile('tev1:4b').configuration, visionModel: '' } })).toContain('correction directe sur image');
    expect(diagramProtocolProfileIssue({ ...profile('qwen3.5:4b', 'generative'),
      configuration: { ...profile('qwen3.5:4b', 'generative').configuration, visionModel: '' } })).toBeNull();
    expect(diagramProtocolProfileIssue({ ...profile('d1:3b'),
      configuration: { ...profile('d1:3b').configuration, visionModel: '' } })).toBeNull();
    expect(diagramProtocolProfileIssue({ ...profile('d1:3b'),
      configuration: { ...profile('d1:3b').configuration, apiCompatible: true, endpoint: 'https://remote.example/v1/chat/completions' } })).toContain('System One');
    expect(diagramProtocolProfileIssue({ ...profile('clef-flash', 'visual-decision'),
      configuration: { ...profile('clef-flash', 'visual-decision').configuration, visionModel: '' } })).toBeNull();
  });
  it('propose uniquement les méthodes réellement compatibles avec chaque profil', () => {
    const generative = profile('qwen3.5:9b', 'generative');
    generative.configuration.endpoint = 'http://localhost:1234';
    expect(availableDiagramMethods(generative)).toEqual(['direct-image-generative']);
    expect(selectDiagramMethods(generative, 'direct-image-generative')).toEqual(['direct-image-generative']);
    expect(selectDiagramMethods(generative, 'direct-image-batch')).toEqual(['direct-image-batch']);
    expect(selectDiagramMethods(profile('d1:3b'), 'direct-image-batch')).toEqual([]);
    expect(selectDiagramMethods(generative, 'vision-then-analysis')).toEqual([]);
    expect(diagramMethodIssue(generative, 'vision-then-analysis')).toContain('anciens résultats');
    expect(diagramMethodIssue(generative, 'direct-image-systemone')).toContain('System One');

    const remote = { ...generative, configuration: { ...generative.configuration,
      endpoint: 'https://ai.example/v1/chat/completions', apiCompatible: true } };
    expect(selectDiagramMethods(remote, 'compare')).toEqual(['direct-image-generative']);
    expect(diagramMethodIssue(remote, 'compare')).toBeNull();

    const qwen4b = profile('qwen3.5:4b', 'generative');
    expect(selectDiagramMethods(qwen4b, 'compare')).toEqual(['direct-image-generative', 'direct-image-decision-hybrid-zoom', 'parallel-adaptive-zoom']);
    expect(selectDiagramMethods(qwen4b, 'compare-thinking')).toEqual([
      'direct-image-generative', 'direct-image-generative-thinking',
    ]);
    expect(selectDiagramMethods(qwen4b, 'direct-image-generative-thinking')).toEqual(['direct-image-generative-thinking']);
    expect(selectDiagramMethods(generative, 'compare-thinking')).toEqual([
      'direct-image-generative', 'direct-image-generative-thinking',
    ]);
    expect(selectDiagramMethods(generative, 'direct-image-generative-thinking')).toEqual(['direct-image-generative-thinking']);
    // Eligibility depends on the selected endpoint and method.
    expect(selectDiagramMethods(profile('custom-vision-reasoner:latest', 'generative'), 'compare-thinking'))
      .toEqual(['direct-image-generative', 'direct-image-generative-thinking']);
    expect(selectDiagramMethods({ ...qwen4b, configuration: {
      ...qwen4b.configuration, endpoint: 'https://ollama.example', apiCompatible: false,
    } }, 'compare-thinking')).toEqual([]);
    expect(selectDiagramMethods({ ...qwen4b, configuration: {
      ...qwen4b.configuration, endpoint: 'https://api.example/v1/chat/completions', apiCompatible: true,
    } }, 'direct-image-generative-thinking')).toEqual([]);

    const d1 = profile('d1:3b');
    expect(selectDiagramMethods(d1, 'compare')).toEqual(['direct-image-systemone']);
    expect(selectDiagramMethods(profile('tev1:4b'), 'compare')).toEqual([]);
    expect(diagramMethodIssue(profile('tev1:4b'), 'direct-image-systemone')).toContain('TEV1');
    expect(selectDiagramMethods(profile('clef-flash', 'visual-decision'), 'compare')).toEqual(['direct-image-systemone']);
    const withoutVision = { ...d1, configuration: { ...d1.configuration, visionModel: '' } };
    expect(selectDiagramMethods(withoutVision, 'compare')).toEqual(['direct-image-systemone']);
  });

  it('rejects decision-only models as OCR readers before making an /api/chat request', () => {
    const d1Reader = { ...profile('d1:3b'), configuration: {
      ...profile('d1:3b').configuration, visionModel: 'd1:3b',
    } };
    expect(selectDiagramMethods(d1Reader, 'compare')).toEqual(['direct-image-systemone']);
    expect(selectDiagramMethods(d1Reader, 'vision-then-analysis')).toEqual([]);
    expect(diagramMethodIssue(d1Reader, 'vision-then-analysis')).toContain('retirée');
    expect(diagramFailureCategory('Ollama HTTP 400 : "d1:3b" does not support chat')).toBe('unsupported-chat');
    expect(diagramFailureCategory(diagramMethodIssue(d1Reader, 'vision-then-analysis')!)).not.toBe('unsupported-chat');

    const tevReader = { ...profile('tev1:4b'), configuration: {
      ...profile('tev1:4b').configuration, visionModel: 'tev1:4b',
    } };
    expect(selectDiagramMethods(tevReader, 'vision-then-analysis')).toEqual([]);
    expect(diagramMethodIssue(tevReader, 'vision-then-analysis')).toContain('retirée');
  });

    it('keeps the batch method distinct and does not sum overlapping native durations', () => {
      const base = record({ ...result(), directVisualDecision: false });
      base.configurations = [{ ...base.configurations[0]!, directVisualDecision: false, directGenerativeVision: true, correctionMethod: 'generative' }];
      const report = buildScientificDiagramProtocolReport([
        { repetition: 1, record: base, clientDurationMs: 80_000 },
        { repetition: 1, record: { ...base, diagramBatch: true }, clientDurationMs: 25_000 },
      ], SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC, {}, 1, '2026-11-27T17:00:00Z', 1);
      expect(report.experiments.map(run => run.method)).toEqual(['direct-image-generative', 'direct-image-batch']);
      expect(report.experiments[1]).toMatchObject({ providerDurationMs: null, clientDurationMs: 25_000 });
    });

    it('persists tagged client performance independently of native engine timing', () => {
      const output = buildScientificDiagramProtocolReport([
        { repetition: 1, record: record(), clientDurationMs: 24_600 },
      ], SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC, {}, 1, '2026-11-21T17:00:00Z', 1);
      expect(output.experiments[0]?.clientDurationMs).toBe(24_600);
      const legacy = buildScientificDiagramProtocolReport([
        { repetition: 1, record: record() },
      ], SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC, {}, 1, '2026-11-21T17:00:00Z', 1);
      expect(legacy.experiments[0]?.clientDurationMs).toBeNull();
    });

    it('sépare les mesures des méthodes du même profil sans exporter de secret', () => {
    const twoStep = { ...record({ ...result(), directVisualDecision: false, diagnosticRuns: [] }),
      configurations: [{ ...record().configurations[0]!, directVisualDecision: false }] };
    const directGenerative = { ...record({ ...result(), directVisualDecision: false, diagnosticRuns: [] }),
      configurations: [{ ...record().configurations[0]!, directVisualDecision: false, directGenerativeVision: true }] };
    const directDecision = record();
    const report = buildScientificDiagramProtocolReport([
      { repetition: 1, record: twoStep }, { repetition: 1, record: directGenerative },
      { repetition: 1, record: directDecision },
    ], SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC, {}, 1, 'test', 1);
    expect(report.summaries.map((summary) => summary.method)).toEqual([
      'vision-then-analysis', 'direct-image-generative', 'direct-image-systemone',
    ]);
    expect(report.summaries.every((summary) => summary.runsCompleted === 1)).toBe(true);
    expect(JSON.stringify(report)).not.toContain('PRIVATE_BASE64_IMAGE');
    expect(JSON.stringify(report)).not.toContain('PRIVATE_API_KEY');
  });

  it('sépare Think OFF et Think ON dans le rapport et conserve seulement un booléen observé', () => {
    const base = record({ ...result(), directVisualDecision: false, diagnosticRuns: [{
      kind: 'model', stage: 'analysis', model: 'qwen3.5:4b', raw: 'PRIVATE_REASONING_NEVER_EXPORT',
      elapsedMs: 100, thinkingPresent: false, generatedTokens: 60,
    }] });
    const off = { ...base, configurations: [{
      ...base.configurations[0]!, correctionMethod: 'generative' as const,
      directVisualDecision: false, directGenerativeVision: true, thinking: false,
    }] };
    const on = { ...base, configurations: [{
      ...base.configurations[0]!, correctionMethod: 'generative' as const,
      directVisualDecision: false, directGenerativeVision: true, thinking: true,
    }], results: [{
      ...base.results[0]!, diagnosticRuns: [{
        kind: 'model' as const, stage: 'analysis' as const, model: 'qwen3.5:4b',
        raw: 'PRIVATE_REASONING_NEVER_EXPORT', elapsedMs: 500, thinkingPresent: true, generatedTokens: 150,
      }],
    }] };
    const report = buildScientificDiagramProtocolReport([
      { repetition: 1, record: off }, { repetition: 1, record: on },
    ], SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC, {}, 1, 'test', 1);
    expect(report.summaries.map((summary) => summary.method)).toEqual([
      'direct-image-generative', 'direct-image-generative-thinking',
    ]);
    expect(report.experiments.map((entry) => [entry.method, entry.thinkingRequested, entry.thinkingObserved,
      entry.diagnostics.generatedTokens])).toEqual([
      ['direct-image-generative', false, false, 60],
      ['direct-image-generative-thinking', true, true, 150],
    ]);
    expect(JSON.stringify(report)).not.toMatch(/PRIVATE_REASONING_NEVER_EXPORT|PRIVATE_API_KEY|PRIVATE_BASE64_IMAGE/);
  });

  it('lit les décisions visuelles sans déduire absent lorsque le modèle ne répond pas', () => {
    const observations = diagramObservations(result(), SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC);
    expect(observations).toHaveLength(15);
    expect(observations[0]).toMatchObject({ choice: 'present', probability: 0.9 });
    expect(observations[1]).toMatchObject({ choice: 'absent', probability: 0.8 });
    expect(observations[2]).toMatchObject({ choice: 'uncertain', probability: null });
    expect(diagramObservations(result('failed'), SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC)
      .every((item) => item.choice === 'uncertain')).toBe(true);
  });
  it('mesure la stabilité séparément de la justesse et exclut les images et secrets du rapport', () => {
    const gold = { [diagramTargetKey('drawing', 'drawing-page')]: 'present' as const,
      [diagramTargetKey('drawing', 'drawing-centered')]: 'present' as const };
    const report = buildScientificDiagramProtocolReport(
      [1, 2, 3].map((repetition) => ({ repetition, record: record() })),
      SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC, gold, 3, '2026-11-07T12:00:00Z', 1,
    );
    expect(report.summaries[0]).toMatchObject({
      runsCompleted: 3, complete: true, accuracyPercent: 50,
      stableResolvedTargets: 2, labelledTargets: 2, coveragePercent: 13.3,
    });
    const exported = JSON.stringify(report);
    for (const secret of ['PRIVATE_BASE64_IMAGE', 'PRIVATE_API_KEY', 'SECRET_SERVER', 'PRIVATE_RAW', 'PRIVATE_PROMPT']) {
      expect(exported).not.toContain(secret);
    }
    expect(report.experiments).toHaveLength(3);
    const noGold = buildScientificDiagramProtocolReport(
      [{ repetition: 1, record: record() }], SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC, {}, 3, 'today', 1,
    );
    expect(noGold.summaries[0]).toMatchObject({ complete: false, accuracyPercent: null, stableResolvedTargets: null });
  });
  it('ne prétend jamais mesurer la stabilité ni la réussite à chaque fois sur un seul passage', () => {
    const gold = { [diagramTargetKey('drawing', 'drawing-page')]: 'present' as const };
    const single = buildScientificDiagramProtocolReport(
      [{ repetition: 1, record: record() }], SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC,
      gold, 1, '2026-11-08T12:00:00Z', 1,
    );
    expect(single.summaries[0]?.decisions[0]).toMatchObject({
      reference: 'present', choices: ['present'],
      stable: false, stableAndResolved: null, correctEveryTime: null,
    });
    expect(single.summaries[0]?.stableResolvedTargets).toBeNull();
    expect(single.summaries[0]?.correctEveryTime).toBeNull();
  });

  it.each(['grading.full-repair', 'diagram.direct-stable-prefix-repair'])(
    'diagnostique les réparations %s sans jamais exporter de secrets', promptId => {
    const base = result('failed');
    const first = { ...base.diagnosticRuns![0]!, promptId: 'grading.full',
      model: 'qwen3.5:4b', doneReason: 'length',
      requestPayload: 'IMAGE_SECRETE', requestPrompt: 'PROMPT_SECRET',
      requestMetadata: { ...base.diagnosticRuns![0]!.requestMetadata!,
        options: { contextTokens: 8192, generationTokenLimit: 2048 } },
      generatedTokens: 2048, raw: 'CONTENU_CONFIDENTIEL',
    };
    const repaired = { ...first, promptId, doneReason: 'stop',
      generatedTokens: 712, raw: 'AUTRE_CONTENU_CONFIDENTIEL',
      error: 'ERREUR_INTERNE_SECRETE',
    };
    const failed: ModelEvaluationResultSnapshot = {
      ...base, directVisualDecision: false,
      diagnosticRuns: [first, repaired],
      error: 'Réponse tronquée ou JSON invalide après une tentative de réparation : SECRET_SERVER_TOKEN',
    };
    expect(diagramFailureCategory(failed.error)).toBe('invalid-or-incomplete-output');
    expect(diagramFailureCategory('Analyse incomplète : done_reason=length, num_predict=2048')).toBe('generation-limit');
    expect(diagramFailureCategory('Le modèle met trop de temps à répondre')).toBe('timeout');
    expect(diagramAnalysisDiagnostics(failed)).toEqual({
      analysisCalls: 2, repairCalls: 1, generationLimitHits: 1,
      generationBudgetTokens: 2048, generatedTokens: 2760,
      analysisCallTraces: [
        { role: 'primary', provider: 'openai-compatible', imageCount: 1, elapsedMs: 2500,
          contextTokens: 8192, outputLimit: 2048, promptTokens: null,
          generatedTokens: 2048, doneReason: 'length', thinkingObserved: null },
        { role: 'repair', provider: 'openai-compatible', imageCount: 1, elapsedMs: 2500,
          contextTokens: 8192, outputLimit: 2048, promptTokens: null,
          generatedTokens: 712, doneReason: 'stop', thinkingObserved: null },
      ],
    });
    const generative = {
      ...record(failed),
      configurations: [{ ...record().configurations[0]!, analysisModel: 'qwen3.5:4b', directGenerativeVision: true }],
    };
    const report = buildScientificDiagramProtocolReport(
      [{ repetition: 1, record: generative }],
      SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC, {}, 1, 'today', 1,
    );
    expect(report.experiments[0]).toMatchObject({
      method: 'direct-image-generative', failureCategory: 'invalid-or-incomplete-output',
      diagnostics: { analysisCalls: 2, repairCalls: 1, generationLimitHits: 1 },
    });
    const serialized = JSON.stringify(report);
    for (const secret of ['IMAGE_SECRETE', 'PROMPT_SECRET', 'SECRET_SERVER_TOKEN',
      'CONTENU_CONFIDENTIEL', 'ERREUR_INTERNE_SECRETE', 'SECRET_SERVER']) {
      expect(serialized).not.toContain(secret);
    }
  });

  it('exporte uniquement les événements de zoom observés et distingue zéro de non mesuré', () => {
    const base = result();
    const rubric = SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC;
    const first = rubric.criteria[0]!;
    const criterion = '1/' + rubric.criteria.length + ' · ' + first.title;
    const report = diagramAnalysisDiagnostics({
      diagnosticRuns: [{
        ...base.diagnosticRuns![0]!,
        requestPayload: JSON.stringify({ attempts: [
          { input: '[TEXT / IMAGE REDACTED]', tools: ['inspect_region'], apiKey: 'SECRET_KEY' },
          { smartZoomRound: { criterion, turn: 1, cropCount: 0, responseMs: 50, inputTokens: 900, outputTokens: 12, response: 'SECRET_RESPONSE' } },
          { smartZoom: { criterion, status: 'inspected', region: { page: 1, x: 0.2, y: 0.3, width: 0.4, height: 0.5, secret: 'SECRET_REGION' }, cropWidth: 800, cropHeight: 600, cropMs: 12, image: 'SECRET_IMAGE' } },
          { smartZoomRound: { criterion, turn: 2, cropCount: 1, responseMs: 73, inputTokens: 1200, outputTokens: 35 } },
          { smartZoom: { criterion: 'SECRET_LABEL', status: 'rejected', region: { page: 1, x: 99 }, cropMs: -1 } },
          { smartZoom: { status: 'SECRET_STATUS' } },
        ] }),
      }, {
        ...base.diagnosticRuns![0]!,
        requestPayload: JSON.stringify({ attempts: [{ input: '[TEXT / IMAGE REDACTED]', tools: ['inspect_region'] }] }),
      }, {
        ...base.diagnosticRuns![0]!,
        requestPayload: JSON.stringify({ attempts: [{ input: '[TEXT / IMAGE REDACTED]', tools: [] }] }),
      }],
    }, rubric);
    expect(report.analysisCallTraces[0]?.smartZoom).toEqual({
      offered: true, observedRequests: 2, cropsPrepared: 1, rejected: 1,
      cropsInReadableResponses: 1,
      rounds: [
        { criterionId: first.id, turn: 1, cropCount: 0, responseMs: 50, inputTokens: 900, outputTokens: 12 },
        { criterionId: first.id, turn: 2, cropCount: 1, responseMs: 73, inputTokens: 1200, outputTokens: 35 },
      ],
      events: [
        { criterionId: first.id, status: 'inspected', region: { page: 1, x: 0.2, y: 0.3, width: 0.4, height: 0.5 }, cropWidth: 800, cropHeight: 600, cropMs: 12 },
        { criterionId: null, status: 'rejected', region: null, cropWidth: null, cropHeight: null, cropMs: null },
      ],
    });
    expect(report.analysisCallTraces[1]?.smartZoom).toEqual({ offered: true, observedRequests: 0, cropsPrepared: 0, rejected: 0, events: [] });
    expect(report.analysisCallTraces[2]).not.toHaveProperty('smartZoom');
    expect(JSON.stringify(report)).not.toContain('SECRET_');
  });

  it('considère les traces absentes comme données non mesurées, jamais un nombre de tokens inventé', () => {
    expect(diagramAnalysisDiagnostics({ diagnosticRuns: [] })).toEqual({
      analysisCalls: 0, repairCalls: 0, generationLimitHits: 0,
      generationBudgetTokens: null, generatedTokens: null, analysisCallTraces: [],
    });
  });

  it('récupère les choix natifs TEV1 sur transcription même si le modèle ne peut attribuer une note', () => {
    const base = result();
    const textRun: ModelEvaluationResultSnapshot = {
      ...base, directVisualDecision: false, score: null, proposal: null,
      transcription: 'Mitose végétale, schéma sur feuille.',
      diagnosticRuns: [{
        ...base.diagnosticRuns![0]!,
        promptId: 'decision.system-one',
        requestMetadata: { ...base.diagnosticRuns![0]!.requestMetadata!, imageCount: 0 },
        raw: JSON.stringify({ answers: {
          criterion_1_expected_1: { choice: 'present', probabilities: { present: 0.82 } },
          criterion_1_expected_2: { choice: 'partial', probabilities: { partial: 0.61 } },
          criterion_2_expected_1: { choice: 'absent', probabilities: { absent: 0.97 } },
          criterion_3_expected_1: { choice: 'uncertain', probabilities: { uncertain: 0.95 } },
        } }),
      }],
    };
    const observations = diagramObservations(textRun, SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC);
    expect(observations).toHaveLength(15);
    expect(observations[0]).toMatchObject({ choice: 'present', decisionSource: 'native-text', probability: 0.82 });
    expect(observations[1]).toMatchObject({ choice: 'partial', decisionSource: 'native-text', probability: 0.61 });
    expect(observations[6]).toMatchObject({ choice: 'absent', decisionSource: 'native-text' });
    expect(observations[12]).toMatchObject({ choice: 'uncertain', decisionSource: 'native-text' });
    expect(observations[2]).toMatchObject({ choice: 'uncertain', decisionSource: 'none' });
    const gold = { [diagramTargetKey('drawing', 'drawing-page')]: 'present' as const };
    const report = buildScientificDiagramProtocolReport(
      [{ repetition: 1, record: record(textRun) }],
      SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC, gold, 1, 'test', 1,
    );
    expect(report.experiments[0]).toMatchObject({
      method: 'vision-then-analysis', scoreStatus: 'invalid-or-incomplete-proposal', score: null,
    });
    expect(report.summaries[0]).toMatchObject({
      successfulRuns: 1, scoredRuns: 0, unscoredRuns: 1,
      resolvedDecisions: 3, totalDecisions: 15,
      coveragePercent: 20, accuracyPercent: 100,
      stableResolvedTargets: null,
    });
    expect(report.summaries[0]?.decisions[0]?.stable).toBe(false);
    expect(JSON.stringify(report)).not.toContain('PRIVATE_BASE64_IMAGE');
  });

  it('n’affiche pas une fausse exactitude de 0 % quand aucun choix n’est récupéré', () => {
    const noDecisions: ModelEvaluationResultSnapshot = {
      ...result(), directVisualDecision: false, diagnosticRuns: [], proposal: null,
    };
    const gold = { [diagramTargetKey('drawing', 'drawing-page')]: 'present' as const };
    const report = buildScientificDiagramProtocolReport(
      [{ repetition: 1, record: record(noDecisions) }],
      SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC, gold, 1, 'test', 1,
    );
    expect(report.summaries[0]).toMatchObject({
      complete: true, scoredRuns: 0, unscoredRuns: 1, resolvedDecisions: 0,
      accuracyPercent: null, coveragePercent: 0, stableResolvedTargets: null,
    });
    expect(report.summaries[0]?.decisions.every((decision) => !decision.stable)).toBe(true);
  });

  it('exporte points, statut de preuve et arbitrage sans divulguer un texte de copie dans le protocole ordinaire', () => {
    const initial = result();
    const populated: ModelEvaluationResultSnapshot = {
      ...initial, directVisualDecision: false, diagnosticRuns: [], score: 0.33,
      proposal: {
        summary: '', finalScore: 0.33, questionsForTeacher: [],
        criteria: [{
          criterionId: 'drawing', points: 0.33, rationale: '', evidence: 'PRIVATE_CRITERION_EVIDENCE',
          confidence: 'low', questionForTeacher: 'PRIVATE_TEACHER_QUESTION',
          subcriteria: [{
            subcriterionId: 'drawing-page', title: 'Occupe toute la page', maxPoints: 0.66,
            points: 0.33, evidence: 'PRIVATE_STUDENT_EVIDENCE', evidenceStatus: 'needs-review',
            questionForTeacher: 'PRIVATE_REVIEW_TEXT',
          }],
        }],
      },
    };
    const output = buildScientificDiagramProtocolReport(
      [{ repetition: 1, record: record(populated) }], SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC,
      {}, 1, '2026-11-14', 1,
    );
    expect(output.experiments[0]!.observations[0]).toMatchObject({
      choice: 'partial', awardedPoints: 0.33, maxPoints: 0.66,
      evidenceState: 'needs-review', modelConfidence: 'low', teacherReviewRequested: true,
    });
    expect(output.experiments[0]!.observations[1]).toMatchObject({
      choice: 'uncertain', awardedPoints: null, evidenceState: 'unavailable',
    });
    expect(JSON.stringify(output)).not.toMatch(/PRIVATE_STUDENT_EVIDENCE|PRIVATE_CRITERION_EVIDENCE|PRIVATE_REVIEW_TEXT|PRIVATE_TEACHER_QUESTION/);
    const synthetic = diagramObservations(populated, SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC,
      { syntheticFixtureEvidence: true });
    // A synthetic experiment still refuses an excerpt that resembles private data.
    expect(synthetic[0]!.syntheticEvidenceExcerpt).toBeUndefined();
    expect(synthetic[0]!.evidenceState).toBe('needs-review');
  });

  it('sélectionne V2 indépendamment de V1 et protège les transcriptions des copies libres', () => {
    const gen = profile('gemma4:12b', 'generative');
    expect(selectDiagramMethods(gen,'graph-first-v2')).toEqual(['graph-first-v2']);
    expect(diagramMethodIssue(gen,'graph-first-v2')).toBeNull();
    expect(diagramMethodIssue(profile('d1:3b'),'graph-first-v2')).toContain('génératif');
    const sensitive = {
      version:'graph-first-v2' as const, model:'gemma4:12b',
      pages:[{page:1,graph:{
        labels:[{id:'l1',text:'PRIVATE_STUDENT_NAME',phase:'metaphase' as const}],
        structures:[{id:'s1',kind:'spindle' as const,phase:'metaphase' as const,visualCue:'Tracé visible'}],
        leaders:[{labelId:'l1',targetId:'s1',status:'connected' as const,tipX:200,tipY:300}],
        layout:'rows' as const,complete:true,
      }}],
    };
    const r=record({...result(),graphEvidence:sensitive});
    r.graphFirst=true;r.graphVersion='v2';
    const privateReport = buildScientificDiagramProtocolReport(
      [{repetition:1,record:r}],SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC,
      {},1,'now',1,
    );
    expect(privateReport.experiments[0]!.method).toBe('graph-first-v2');
    expect(privateReport.experiments[0]!.graphEvidence).toBeUndefined();
    expect(JSON.stringify(privateReport)).not.toContain('PRIVATE_STUDENT_NAME');
    const fixtureReport = buildScientificDiagramProtocolReport(
      [{repetition:1,record:r}],SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC,
      {},1,'now',1,{syntheticFixtureEvidence:true},
    );
    expect(fixtureReport.experiments[0]!.graphEvidence?.version).toBe('graph-first-v2');
  });

  it('distingue un échec avant analyse sans exporter ses éventuels secrets', () => {
    const failed: ModelEvaluationResultSnapshot = {
      ...result('failed'), error: 'https://PRIVATE_ENDPOINT?apiKey=PRIVATE_API_KEY',
      readingMs: 0, analysisMs: 0, diagnosticRuns: [],
    };
    const report = buildScientificDiagramProtocolReport(
      [{ repetition: 1, record: record(failed) }],
      SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC, {}, 1, 'test', 1,
    );
    expect(report.summaries[0]).toMatchObject({
      successfulRuns: 0, failedRuns: 1, resolvedDecisions: 0, accuracyPercent: null,
    });
    expect(report.experiments[0]?.error).toContain('avant traitement');
    expect(report.experiments[0]?.failureCategory).toBe('other');
    expect(JSON.stringify(report)).not.toContain('PRIVATE_ENDPOINT');
    expect(JSON.stringify(report)).not.toContain('PRIVATE_API_KEY');
  });
});

it('measures improved visual decisions against the teacher reference and preserves missing cache data', () => {
  const rubric = SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC;
  const parent = rubric.criteria[0]!;
  const sub = parent.subcriteria![0]!;
  const sample = record();
  sample.inspectionStrategy = 'parallel-adaptive-zoom';
  sample.results[0]!.diagnosticRuns![0]!.requestPayload = JSON.stringify({ attempts: [
    { input: '[TEXT / IMAGE REDACTED]', tools: ['inspect_region'] },
    { smartZoom: { subcriterionId: sub.id, status: 'inspected' } },
    { inspectionComparison: { subcriterionId: sub.id, reason: 'visual', before: { points: 0 }, after: { points: sub.maxPoints } } },
  ] });
  const report = buildScientificDiagramProtocolReport([{ repetition: 1, record: sample }], rubric,
    { [diagramTargetKey(parent.id, sub.id)]: 'present' }, 1, '2026-11-29', 1);
  expect(report.experiments[0]?.inspectionMetrics).toMatchObject({
    improvedDecisions: 1, prepared: 1, cachedInputTokens: null, promptEvaluationMs: null,
  });
  expect(JSON.stringify(report)).not.toContain('PRIVATE_BASE64');
});

describe('scientific diagram reasoning policy', () => {
  it('respects the saved profile for normal runs and keeps explicit OFF/ON controls distinct', () => {
    for (const selection of ['compare', 'direct-image-generative', 'direct-image-batch', 'graph-first-v2'] as const) {
      expect(respectsDiagramProfileThinking(selection)).toBe(true);
      expect(diagramResumeMethod('direct-image-generative', selection, true)).toBe('direct-image-generative-thinking');
      expect(diagramResumeMethod('direct-image-generative', selection, false)).toBe('direct-image-generative');
    }
    expect(respectsDiagramProfileThinking('compare-thinking')).toBe(false);
    expect(diagramResumeMethod('direct-image-generative', 'compare-thinking', true)).toBe('direct-image-generative');
    expect(diagramResumeMethod('direct-image-generative-thinking', 'compare-thinking', true)).toBe('direct-image-generative-thinking');
    expect(diagramResumeMethod('direct-image-batch', 'direct-image-batch', true)).toBe('direct-image-batch');
  });
});
