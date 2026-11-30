import type { DiagramCriterionShortcut } from './gradeDiagramImages.ts';
import type { ImageInput, OllamaSettings } from './aiProvider.ts';
import { getRubricSubcriteria } from '../domain/rubric.ts';
import { canUseHybridVisualLogprobs } from '../../shared/domain/hybridVisualLogprobs.ts';
import type { VisualChoiceMeasurement, VisualChoiceProbe } from '../../shared/ports/visualChoiceProbe.ts';

export const decisionHybridDiagramMethod = 'direct-image-decision-hybrid-zoom';
export const decisionHybridDiagramLabel = 'Image → hybride décisionnel + génératif + zoom';

export interface DiagramDecisionTrace extends VisualChoiceMeasurement {
  durationMs: number;
  fast: boolean;
}
export interface DiagramDecisionRun {
  decisions: Record<string, DiagramDecisionTrace>;
  peakConcurrency: number;
  generativeMs?: Record<string, number>;
}

export function createDecisionDiagramShortcut(settings: OllamaSettings, images: ImageInput[], question: string,
  probe: VisualChoiceProbe | undefined, run?: DiagramDecisionRun): DiagramCriterionShortcut {
  if (!probe || !canUseHybridVisualLogprobs(settings))
    throw new Error('La correction hybride sans logprobs nécessite un profil génératif compatible Responses local.');
  return async (criterion, signal, onActivity, sourceCriterionId = criterion.id, preparePages) => {
    const subs = getRubricSubcriteria(criterion);
    const sub = subs[0];
    // An indivisible correction contract must still be evaluated as a whole.
    if (criterion.correctionContract || subs.length !== 1 || !sub || sub.maxPoints <= 0 || criterion.maxPoints !== sub.maxPoints) return null;
    const key = sourceCriterionId + '::' + sub.id;
    if (run && Object.hasOwn(run.decisions, key) && !run.decisions[key]?.fast) return null;
    const activeSignal = signal ?? new AbortController().signal;
    activeSignal.throwIfAborted();
    const started = performance.now();
    let measurement: VisualChoiceMeasurement;
    try {
      measurement = await probe(settings, preparePages ? await preparePages() : images, {
        key, criterionTitle: criterion.title,
        criterionDescription: [criterion.description, ...(criterion.scientificExpectations ?? [])].join('\n'),
        title: sub.title,
        description: [sub.description, ...(sub.scientificExpectations ?? [])].join('\n'),
      }, question, activeSignal);
    } catch {
      measurement = { letter: null };
    }
    activeSignal.throwIfAborted();
    onActivity?.();
    const fast = measurement.letter === 'A';
    if (run) run.decisions[key] = { ...measurement, fast, durationMs: performance.now() - started };
    if (!fast) return null;
    const evidence = 'Décision visuelle A en un token · confiance probabiliste indisponible · sans justification visuelle.';
    return {
      summary: 'Proposition visuelle à vérifier.',
      finalScore: sub.maxPoints,
      questionsForTeacher: [],
      criteria: [{
        criterionId: criterion.id, points: sub.maxPoints, rationale: '', evidence, confidence: null,
        subcriteria: [{ subcriterionId: sub.id, title: sub.title, maxPoints: sub.maxPoints,
          points: sub.maxPoints, evidence, evidenceStatus: 'needs-review', decisionSource: 'visual-choice' }],
      }],
    };
  };
}
