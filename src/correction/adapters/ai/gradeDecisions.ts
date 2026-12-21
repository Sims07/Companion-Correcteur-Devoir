import { arrowContext } from '../../../shared/adapters/image/arrowContext.ts';
import { questionGroups } from '../../domain/questionContract.ts';
import { prepareSystemOneRubric, scoreSystemOneRubric } from '../../domain/systemOneDecision.ts';
import { requestSystemOneDecision } from './systemOneTransport.ts';
import type { GradingProvider, GradingRequest, GradingModelSettings } from '../../ports/aiProvider.ts';
import { sumGradeScores } from '../../../shared/domain/scorePrecision.ts';
import { type RubricCriterion } from '../../domain/rubric.ts';
import { normalizedEndpoint } from './modelReadiness.ts';

interface GradeDecisionsInput {
  settings: GradingModelSettings;
  request: GradingRequest;
  onCriterionUpdate: Parameters<GradingProvider['generate']>[5];
  onProgress: Parameters<GradingProvider['generate']>[7];
  directVisualDecision: boolean;
  signal: AbortSignal | undefined;
  scopedGroups: ReturnType<typeof questionGroups> | undefined;
  transcription: string | undefined;
  subjectTranscription: string | undefined;
  decisionConnection: Pick<GradingModelSettings, 'endpoint' | 'apiKey'>;
  analysisModel: string;
  fetchImpl: typeof fetch;
  onDiagnosticResult: Parameters<GradingProvider['generate']>[4];
}

export async function gradeDecisions({
  settings, request, onCriterionUpdate, onProgress, directVisualDecision, signal, scopedGroups,
  transcription, subjectTranscription, decisionConnection, analysisModel, fetchImpl,
  onDiagnosticResult,
}: GradeDecisionsInput) {
  if (settings.diagnosticStrategy && settings.diagnosticStrategy !== 'single') {
    throw new Error('Le mode décisionnel ne prend pas encore en charge les stratégies de comparaison ou d’arbitrage.');
  }
  const parsedRubric = JSON.parse(request.rubric) as { criteria?: RubricCriterion[] };
  const criteria = parsedRubric.criteria ?? [];
  if (!criteria.length) throw new Error('Le mode décisionnel requiert un barème structuré avec au moins un critère.');
  const proposals: import('../../domain/grading.ts').CriterionProposal[] = [];
  // System One accepts multiple closed questions in one request. Reuse the
  // student's transcription ONCE, including on larger 20-point rubrics.
  for (const [index, criterion] of criteria.entries()) {
    onCriterionUpdate?.({ criterionId: criterion.id, index: index + 1, total: criteria.length, attempt: 1, status: 'started' });
    onProgress?.({ type: 'criterion', criterionIndex: index + 1, criterionTotal: criteria.length, status: 'started' });
  }
  try {
    const visualHints = directVisualDecision && criteria.some(c => c.analysisMode === 'scientific-diagram')
      ? await arrowContext(request.images ?? [], request.pageNumbers, signal) : '';
    for (const group of scopedGroups ?? [{ criteria, transcription: transcription ?? '', question: request.question }]) {
      if (signal?.aborted) throw new DOMException('Traitement arrêté', 'AbortError');
      const prepared = prepareSystemOneRubric({
        ...group,
        ...(subjectTranscription && !group.criteria.some(c => c.correctionContract?.question) ? { subjectTranscription } : {}),
        ...(directVisualDecision ? { visualEvidence: true, visualHints } : {}),
      });
      const result = await requestSystemOneDecision({
        endpoint: normalizedEndpoint(decisionConnection.endpoint), model: analysisModel, prepared, fetchImpl,
        apiKey: decisionConnection.apiKey,
        ...(directVisualDecision ? { images: request.images } : {}),
        ...(signal ? { signal } : {}), onDiagnosticResult,
      });
      const scored = scoreSystemOneRubric(group.transcription, prepared, result, directVisualDecision);
      scored.forEach((proposal) => {
        const index = criteria.findIndex((criterion) => criterion.id === proposal.criterionId);
        proposals.push(proposal);
        onCriterionUpdate?.({ criterionId: proposal.criterionId, index: index + 1, total: criteria.length, attempt: 1, status: 'completed', proposal });
        onProgress?.({ type: 'criterion', criterionIndex: index + 1, criterionTotal: criteria.length, status: 'completed' });
      });
    }
    proposals.sort((a, b) => criteria.findIndex(c => c.id === a.criterionId) - criteria.findIndex(c => c.id === b.criterionId));
  } catch (cause) {
    if (signal?.aborted) throw cause;
    const detail = cause instanceof Error ? cause.message : 'Réponse décisionnelle inexploitable.';
    criteria.forEach((criterion, index) => {
      if (proposals.some(proposal => proposal.criterionId === criterion.id)) return;
      onCriterionUpdate?.({ criterionId: criterion.id, index: index + 1, total: criteria.length, attempt: 1, status: 'failed', error: detail });
      onProgress?.({ type: 'criterion', criterionIndex: index + 1, criterionTotal: criteria.length, status: 'failed' });
    });
    throw new Error('Décision native indisponible : ' + detail);
  }
  return JSON.stringify({
    summary: directVisualDecision ? 'Décisions provisoires directement sur les photos, à vérifier par le professeur.' : 'Décisions structurées selon les attendus du barème.',
    criteria: proposals,
    questionsForTeacher: proposals.flatMap((item) => item.questionForTeacher ? [item.questionForTeacher] : []),
    finalScore: sumGradeScores(proposals.map((item) => item.points)),
  });
}
