import { sumGradeScores } from '../../../shared/domain/scorePrecision.ts';
import { buildArbitrationPrompt, buildArbitrationRepairPrompt } from './prompts/repairPrompts.ts';
import type { DiagnosticModelResult, GradingProvider, GradingRequest } from '../../ports/aiProvider.ts';
import { parseGradingProposal } from '../../domain/grading.ts';
import { resolveCloseDiagnosticCriteria } from '../../domain/diagnosticResolution.ts';
import { parseArbitrationDecisions } from '../../domain/arbitrationDecision.ts';
import { createGradingStream } from './gradingStream.ts';

interface ArbitrationInput {
  request: GradingRequest;
  transcription?: string;
  arbitratorModel: string;
  sendStream: ReturnType<typeof createGradingStream>;
  onChunk: Parameters<GradingProvider['generate']>[1];
  onDiagnosticResult: Parameters<GradingProvider['generate']>[4];
  analysisThink: boolean | string;
  validateGrading: <T>(validate: () => T) => T;
  getMetrics: () => Omit<DiagnosticModelResult, 'raw'> | null;
}

export async function arbitrateGrades(firstResult: string, secondResult: string, {
  request, transcription, arbitratorModel, sendStream, onChunk, onDiagnosticResult,
  analysisThink, validateGrading, getMetrics,
}: ArbitrationInput): Promise<string> {
  const rubric = JSON.parse(request.rubric) as { title: string; criteria: Array<{ id: string; title: string; description: string; maxPoints: number }> };
  const firstProposal = parseGradingProposal(firstResult, rubric);
  const secondProposal = parseGradingProposal(secondResult, rubric);
  const resolution = resolveCloseDiagnosticCriteria(firstProposal, secondProposal, rubric);

  if (resolution.disputedCriterionIds.length === 0) {
    const automatic = {
      summary: 'Accord des deux évaluateurs ; aucune intervention du juge nécessaire.',
      criteria: resolution.automaticCriteria,
      questionsForTeacher: [],
      finalScore: sumGradeScores(resolution.automaticCriteria.map(criterion => criterion.points)),
    };
    const raw = JSON.stringify(automatic);
    onDiagnosticResult?.({ kind: 'arbitrator', stage: 'arbitration', model: arbitratorModel, raw, elapsedMs: 0 });
    return raw;
  }

  const disputedIds = new Set(resolution.disputedCriterionIds);
  const disputedRubric = {
    title: rubric.title,
    criteria: rubric.criteria.filter((criterion) => disputedIds.has(criterion.id)),
  };
  const selectCriteria = (result: { criteria: Array<{ criterionId: string; points: number; rationale: string; evidence: string; confidence: string | null; questionForTeacher?: string }> }) => ({
    criteria: result.criteria.filter((criterion) => disputedIds.has(criterion.criterionId)),
  });
  const arbitrationSchema = {
    type: 'object', additionalProperties: false, required: ['decisions'],
    properties: { decisions: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['criterionId', 'selected', 'reason'],
      properties: { criterionId: { type: 'string', enum: resolution.disputedCriterionIds }, selected: { type: 'string', enum: ['avis1', 'avis2'] }, reason: { type: 'string' } },
    } } },
  };
  const arbitrationPrompt = buildArbitrationPrompt(disputedRubric, transcription ?? '', selectCriteria(firstProposal), selectCriteria(secondProposal));
  let doneReason: string | undefined;
  const tracking = { kind: 'arbitrator', stage: 'arbitration', deferResult: true, allowTruncated: true,
    onDoneReason: (reason: string) => { doneReason = reason; } } as const;
  const validateArbitration = (raw: string) => {
    if (doneReason === 'length') throw new Error('Limite de génération atteinte avant la fin de l’arbitrage.');
    return parseArbitrationDecisions(raw, resolution.disputedCriterionIds, firstProposal.criteria, secondProposal.criteria);
  };
  let raw = await sendStream(arbitratorModel, arbitrationPrompt, undefined, onChunk, arbitrationSchema, analysisThink, { ...tracking,
    promptId: 'grading.arbitration', intent: 'Arbitrer les désaccords entre modèles', context: 'Modèle ' + arbitratorModel + ' · ' + resolution.disputedCriterionIds.length + ' critère(s) litigieux' });
  let decisions;
  try { decisions = validateGrading(() => validateArbitration(raw)); }
  catch (cause) {
    const reason = cause instanceof Error ? cause.message : 'réponse invalide';
    const repairPrompt = buildArbitrationRepairPrompt(arbitrationPrompt, raw, reason);
    doneReason = undefined;
    raw = await sendStream(arbitratorModel, repairPrompt, undefined, onChunk, arbitrationSchema, analysisThink, { ...tracking,
      promptId: 'grading.arbitration-repair', intent: 'Réparer la réponse d’arbitrage', context: 'Réparation JSON' });
    decisions = validateGrading(() => validateArbitration(raw));
  }
  const judgedCriteria = resolution.disputedCriterionIds.map((criterionId) => {
    const decision = decisions.find((item) => item.criterionId === criterionId)!;
    const first = firstProposal.criteria.find((item) => item.criterionId === criterionId)!;
    const second = secondProposal.criteria.find((item) => item.criterionId === criterionId)!;
    const selected = decision.selected === 'avis1' ? first : second;
    return { ...selected, rationale: `Arbitrage : ${decision.reason} Note retenue depuis ${decision.selected}.` };
  });
  const mergedCriteria = [...resolution.automaticCriteria, ...judgedCriteria].sort(
    (a, b) => rubric.criteria.findIndex((criterion) => criterion.id === a.criterionId) - rubric.criteria.findIndex((criterion) => criterion.id === b.criterionId),
  );
  const merged = {
    summary: 'Correction fusionnée : accords/moyennes automatiques et décisions du juge sur les seuls critères litigieux.',
    criteria: mergedCriteria,
    questionsForTeacher: [],
    finalScore: sumGradeScores(mergedCriteria.map(criterion => criterion.points)),
  };
  const mergedRaw = JSON.stringify(merged);
  const lastDiagnosticMetrics = getMetrics();
  if (lastDiagnosticMetrics?.stage === 'arbitration') {
    onDiagnosticResult?.({ ...lastDiagnosticMetrics, kind: 'arbitrator', stage: 'arbitration', model: arbitratorModel, raw });
  }
  return mergedRaw;
}
