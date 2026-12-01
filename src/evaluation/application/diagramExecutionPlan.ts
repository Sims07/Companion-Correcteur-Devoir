import { resolveDiagramGranularity, type CriterionLevel } from '../../ai-engine/api/execution.ts';
import { resolveCriterionLevel } from '../../shared/domain/concurrencyCalibration.ts';
import type { AiModelConfiguration } from '../../shared/domain/aiModelProfiles.ts';
import { CONTROLLED_DIAGRAM_CONCURRENCY } from '../domain/radarControlledBenchmark.ts';
import { isInspectionStrategy } from '../domain/inspectionStrategies.ts';
import { decisionHybridDiagramMethod } from '../../correction/api/index.ts';
import type { DiagramMethod } from '../domain/scientificDiagramProtocol.ts';

export function diagramExecutionPlan(config: AiModelConfiguration, method: DiagramMethod | undefined, controlled: boolean, criteria: number): { parallelLevel?: CriterionLevel; diagramGranularity?: 'criterion' | 'subcriterion' } {
  if (method === 'direct-image-batch') return { parallelLevel: CONTROLLED_DIAGRAM_CONCURRENCY, diagramGranularity: 'criterion' as const };
  const inspection = isInspectionStrategy(method);
  const decision = method === decisionHybridDiagramMethod;
  const hybrid = decision || method === 'direct-image-hybrid' || method === 'direct-image-hybrid-zoom';
  const explicit = config.multimodalPrefixMode || config.callScheduling === 'synchronized-waves' || config.sharedResponsesCorrection;
  if (!inspection && !hybrid && !(method && explicit && config.criterionByCriterion)) return {};
  const parallelLevel = controlled ? CONTROLLED_DIAGRAM_CONCURRENCY : resolveCriterionLevel(config, criteria);
  return { parallelLevel, diagramGranularity: inspection || decision ? 'subcriterion' as const
    : resolveDiagramGranularity(config.diagramGranularity, parallelLevel, criteria) };
}
