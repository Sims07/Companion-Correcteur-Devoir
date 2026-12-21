// Published correction vocabulary used by the model-evaluation domain.
export { parseGradingProposal, type CriterionProposal, type GradingProposal } from '../domain/grading.ts';
export {
  getRubricSubcriteria, rubricEvaluationSignature, validateRubric,
  type Rubric, type RubricCriterion,
} from '../domain/rubric.ts';
export { parseScientificDiagramRubric, SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC } from '../domain/scientificDiagramRubric.ts';
export { expectedDecisionTargets, isNativeDecisionModel, isVisualDecisionModel } from '../domain/systemOneDecision.ts';
export type { GradingOutcome } from './gradingOutcome.ts';
export { reportGradingOutcome } from '../application/reportGradingOutcome.ts';
export { diagramSubcriterionPlan } from '../domain/diagramSubcriterionPlan.ts';
export type { SharedDiagramEvent } from '../ports/sharedDiagramParent.ts';
export { gradeDiagramImages, type DiagramImageGradingInput } from '../ports/gradeDiagramImages.ts';
export { createHybridDiagramShortcut } from '../ports/hybridDiagramShortcut.ts';
export type { GradingProvider, GradingModelSettings } from '../ports/aiProvider.ts';

export { createDecisionDiagramShortcut, decisionHybridDiagramMethod, decisionHybridDiagramLabel, type DiagramDecisionRun } from '../ports/decisionDiagramShortcut.ts';
export { correctScientificDiagramDirect } from '../application/directScientificDiagramCorrection.ts';
export { transcribeSubjectReference } from '../application/transcribeSubjectReference.ts';
export { mergeScientificDiagramCriteria, partitionScientificRubric } from '../domain/scientificRubricRouting.ts';
export { routeScientificPages } from '../domain/scientificPageClassification.ts';
export type { CorrectionWorkspaceService } from '../application/correctionWorkspaceService.ts';
export type { ScientificDiagramAnalysisService } from '../application/scientificDiagramAnalysisService.ts';
export type { DiagnosticModelResult } from '../ports/aiProvider.ts';
