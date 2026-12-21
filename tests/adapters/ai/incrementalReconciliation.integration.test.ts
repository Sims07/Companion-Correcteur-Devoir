import { completionServer, readCompletionRequest } from '../../helpers/completionServer.ts';
import { describe, expect, it, vi } from 'vitest';
import { createGradingProvider } from '../../../src/correction/adapters/ai/gradingProvider.ts';
import { parseGradingProposal } from '../../../src/correction/domain/grading.ts';
import { PILOT_RUBRIC } from '../../../src/evaluation/domain/pilotEvaluationProtocol.ts';

function stream(payload: unknown): Response {
  return new Response([
    JSON.stringify({ message: { content: JSON.stringify(payload) }, done: false }),
    JSON.stringify({ message: {}, done: true, eval_count: 150, prompt_eval_count: 1000 }),
  ].join('\n') + '\n', { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } });
}
const criterion = PILOT_RUBRIC.criteria[0]!;
const rubric = { title: 'Test déterministe', criteria: [criterion] };

describe('incremental Ollama generative fallback without invented penalties', () => {
  it('turns a model-generated negative point penalty into a valid zero score without a costly retry', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(stream({
      criterionId: criterion.id, points: -2, confidence: 'high',
      rationale: 'Les deux mécanismes cités sont incorrects.',
      evidence: 'La photosynthèse ne se déroule pas dans les chloroplastes.',
      annotationSuggestion: '',
      subcriteria: [
        { subcriterionId: 'p1', points: -1, evidence: 'ne se déroule pas dans les chloroplastes' },
        { subcriterionId: 'p2', points: -1, evidence: 'n’a pas besoin de lumière' },
      ],
    }));
    const provider = createGradingProvider({
      endpoint: 'http://localhost:11434', visionModel: 'qwen3.5:4b',
      analysisModel: 'qwen3.5:4b', correctionMethod: 'generative', criterionByCriterion: true,
    }, completionServer(fetchMock));
    const raw = await provider.generate({
      question: 'Décrire la photosynthèse selon le barème.',
      rubric: JSON.stringify(rubric),
      transcription: 'Réponse de l’étudiant\nLa photosynthèse ne se déroule pas dans les chloroplastes.',
    });
    const scored = parseGradingProposal(raw, rubric);
    expect(scored.finalScore).toBe(0);
    expect(scored.criteria[0]?.subcriteria?.map((sub) => sub.points)).toEqual([0, 0]);
    expect(scored.criteria[0]?.confidence).toBe('low');
    expect(scored.criteria[0]?.rationale).toContain('notes négatives hors barème');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])('uses validated child evidence without a second model call (missing child=%s)', async (missingChildEvidence) => {
    const testCriterion = { id: 'group', title: 'Analyse', description: 'Analyser une observation.', maxPoints: 2,
      subcriteria: [0.5, 0.25, 1, 0.25].map((maxPoints, index) => ({
        id: 'part-' + index, title: 'Attendu ' + index, description: 'Expliquer l’observation.', maxPoints,
      })) };
    const testRubric = { title: 'Données fictives', criteria: [testCriterion] };
    const evidence = ['La solution devient bleue.', 'Le pH est mesuré.', 'La température reste stable.', 'Le témoin est incolore.'];
    const payload = {
      criterionId: testCriterion.id, points: 0.71, evidence: '', rationale: 'Résultats partiellement expliqués.',
      confidence: 'medium', subcriteria: [0.2, 0.1, 0.3, 0.11].map((points, index) => ({
        subcriterionId: 'part-' + index, points, evidence: missingChildEvidence && index === 1 ? '' : evidence[index],
        rationale: 'Crédit partiel.',
      })),
    };
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => stream(payload));
    const provider = createGradingProvider({
      endpoint: 'http://localhost:11434', visionModel: 'test',
      analysisModel: 'test', correctionMethod: 'generative', criterionByCriterion: true,
    }, completionServer(fetchMock));
    const generate = () => provider.generate({ question: 'Analyser.', rubric: JSON.stringify(testRubric), transcription: evidence.join(' ') });
    if (missingChildEvidence) {
      await expect(generate()).rejects.toThrow(/Analyse incomplète/);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      return;
    }
    const scored = parseGradingProposal(await generate(), testRubric);
    expect(scored.finalScore).toBe(0.71);
    expect(scored.criteria[0]?.evidence).toBe(evidence[0]);
    expect(scored.criteria[0]?.subcriteria?.map(sub => sub.evidence)).toEqual(evidence);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('recalculates the criterion from its exact subcriteria even when the model reports an invalid sum', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(stream({
      criterionId: criterion.id, points: 2, confidence: 'high',
      rationale: 'Un attendu manque.', evidence: 'se déroule dans les chloroplastes',
      annotationSuggestion: '',
      subcriteria: [
        { subcriterionId: 'p1', points: 1, evidence: 'se déroule dans les chloroplastes' },
        { subcriterionId: 'p2', points: 0, evidence: '' },
      ],
    }));
    const provider = createGradingProvider({
      endpoint: 'http://localhost:11434', visionModel: 'qwen3.5:4b',
      analysisModel: 'qwen3.5:4b', correctionMethod: 'generative', criterionByCriterion: true,
    }, completionServer(fetchMock));
    const raw = await provider.generate({
      question: 'Décrire la photosynthèse selon le barème.',
      rubric: JSON.stringify(rubric), transcription: 'Réponse de l’étudiant\nLa photosynthèse se déroule dans les chloroplastes.',
    });
    const scored = parseGradingProposal(raw, rubric);
    expect(scored.finalScore).toBe(1);
    expect(scored.criteria[0]?.subcriteria?.map((sub) => sub.points)).toEqual([1, 0]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

it.each([true, false])('keeps each justification in the same model call (incremental=%s)', async (criterionByCriterion) => {
  const subcriteria = [
    { subcriterionId: 'p1', points: 1, evidence: 'se déroule dans les chloroplastes', rationale: 'Le lieu du mécanisme est correct.' },
    { subcriterionId: 'p2', points: 0, evidence: 'Aucun autre mécanisme expliqué.', rationale: 'Le rôle de la lumière manque.' },
  ];
  const score = {
    criterionId: criterion.id, points: 1, confidence: 'high',
    rationale: 'Un attendu manque.', evidence: 'se déroule dans les chloroplastes', annotationSuggestion: '', subcriteria,
  };
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(stream(criterionByCriterion
    ? score : { summary: 'Correction test.', criteria: [score], questionsForTeacher: [], finalScore: 1 }));
  const provider = createGradingProvider({
    endpoint: 'http://localhost:11434', visionModel: 'test', analysisModel: 'test',
    correctionMethod: 'generative', criterionByCriterion, detailedJustifications: true,
    ...(!criterionByCriterion ? { diagnosticStrategy: 'single' as const } : {}),
  }, completionServer(fetchMock));
  const raw = await provider.generate({
    question: 'Décrire la photosynthèse selon le barème.',
    rubric: JSON.stringify(rubric), transcription: 'Réponse de l’étudiant\nLa photosynthèse se déroule dans les chloroplastes.',
  });
  const result = parseGradingProposal(raw, rubric);
  expect(result.criteria[0]?.subcriteria?.map(sub => sub.rationale)).toEqual(subcriteria.map(sub => sub.rationale));
  expect(result.finalScore).toBe(1);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const body = readCompletionRequest(String(fetchMock.mock.calls[0]?.[1]?.body));
  expect(JSON.stringify(body.format)).toContain('"required":["subcriterionId","points","evidence","rationale"]');
  expect(JSON.stringify(body.messages)).toContain('même à zéro ou au maximum');
});
