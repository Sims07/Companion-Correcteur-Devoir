import type { LogprobDecision } from '../../shared/domain/visualLogprobDecision.ts';
export type LogprobRadarMethod = 'direct-image-logprobs' | 'direct-image-hybrid' | 'direct-image-hybrid-zoom';
export function isLogprobRadarMethod(method: unknown): method is LogprobRadarMethod {
  return method === 'direct-image-logprobs' || method === 'direct-image-hybrid' || method === 'direct-image-hybrid-zoom';
}

export interface LogprobRadarTrace {
  decisions: Record<string, LogprobDecision>;
  /** One entry per task resolved by the shortcut. */
  fastCriteria: string[];
  totalCriteria: number;
  /** Original rubric targets resolved independently, available for subcriterion runs. */
  fastTargets?: string[];
  probes: number;
  unavailable: boolean;
}
