import { expect, it } from 'vitest';
import { createGradingProvider } from '../../../src/correction/adapters/ai/gradingProvider.ts';
import { gradeDiagramImages } from '../../../src/correction/ports/gradeDiagramImages.ts';
import { validateRubric, type Rubric } from '../../../src/correction/domain/rubric.ts';
import { scoreDiagramFacts } from '../../../src/correction/domain/diagramFacts.ts';
import { createRubricExport } from '../../../src/correction/domain/rubricExport.ts';
import { parseRubricImport } from '../../../src/correction/domain/rubricImport.ts';

const facts = [{ id: 'cell', label: 'Cellule explicitement nommée', points: 0.17 },
  { id: 'organ', label: 'Organe explicitement nommé', points: 0.16 }];
const rubric: Rubric = { title: 'Dessin', criteria: [{
  id: 'title', title: 'Titre', description: 'Vérifier le titre principal.', maxPoints: 0.33, analysisMode: 'scientific-diagram',
  subcriteria: [{ id: 'subject', title: 'Sujet complet', description: '', maxPoints: 0.33, diagramFacts: facts }],
}] };
const visibleCell = { state: 'present', evidence: 'Le titre contient « cellule végétale ».' };
const missingOrgan = { state: 'absent', evidence: 'Aucun organe dans le titre lisible.' };

it('validates weights and round-trips teacher-authored expectations', () => {
  expect(validateRubric(rubric).valid).toBe(true);
  expect(parseRubricImport(createRubricExport(rubric, ['title'])).criteria).toEqual(rubric.criteria);
  const invalid = structuredClone(rubric);
  invalid.criteria[0]!.subcriteria![0]!.diagramFacts![0]!.points = .18;
  expect(validateRubric(invalid).errors.join(' ')).toContain('total des attendus');
});

it('calculates a partial mark and treats unreadability as a pending decision', () => {
  expect(scoreDiagramFacts(facts, { cell: visibleCell, organ: missingOrgan })).toMatchObject({ points: .17 });
  const unreadable = { state: 'unreadable', evidence: 'Dernier mot masqué.' };
  expect(scoreDiagramFacts(facts, { cell: visibleCell, organ: unreadable })).toMatchObject({
    points: .17, assessmentStatus: 'not-evaluated', questionForTeacher: 'Vérifier sur le schéma : Organe explicitement nommé',
  });
  expect(() => scoreDiagramFacts(facts, { cell: visibleCell })).toThrow('manquants');
});

it.each([false, true])('runs real provider grading with targeted re-reading enabled = %s', async reviewDiagramFacts => {
  const calls: Record<string, unknown>[] = [];
  const fetchMock: typeof fetch = async (_url, init) => {
    calls.push(JSON.parse(String(init?.body)));
    const result = calls.length === 1 ? { criteria: { title: {
      evidence: 'Le titre est lisible.', confidence: 'high', questionForTeacher: '',
      subcriteria: { subject: { facts: { cell: visibleCell, organ: missingOrgan } } },
    } } } : { 'attendu-1': { state: 'present', evidence: 'Je lis « racine » en fin de titre.' } };
    return new Response(JSON.stringify({
      id: 'resp_' + calls.length, status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(result) }] }],
    }), { headers: { 'Content-Type': 'application/json' } });
  };
  const provider = createGradingProvider({
    endpoint: 'http://localhost:1234/v1/responses', apiCompatible: true,
    correctionMethod: 'generative', analysisModel: 'qwen',
  }, fetchMock);
  const result = await gradeDiagramImages(provider, { rubric, question: 'Observer le dessin', reviewDiagramFacts,
    images: [{ mimeType: 'image/png', base64: 'T1JJR0lOQUw=' }] }, true);
  expect(result.finalScore).toBe(.17);
  expect(calls).toHaveLength(reviewDiagramFacts ? 2 : 1);
  const firstRequest = JSON.stringify(calls[0]);
  expect(firstRequest).toContain('diagramFacts');
  expect(firstRequest).not.toContain('0.17');
  expect(firstRequest).not.toContain('0.16');
  expect(result.scoreIncomplete).toBe(reviewDiagramFacts ? true : undefined);
  if (reviewDiagramFacts) {
    expect(calls[1]!.previous_response_id).toBeUndefined();
    expect(JSON.stringify(calls[1]!.input)).not.toContain('Cellule explicitement nommée');
    expect(JSON.stringify(calls[1]!.input)).toContain('data:image/png;base64');
    expect(result.questionsForTeacher.join(' ')).toContain('Vérifier sur le schéma');
  }
});
