import type { RadarRoutingSummary } from '../../domain/radarTimeline.ts';

export function RadarRoutingMetrics({ metrics }: { metrics: RadarRoutingSummary }) {
  return <small className="lab-routing-metrics">
    {metrics.probes} sonde(s) logprobs · {metrics.runs} dessin(s)/passage(s)
    {metrics.generativeCriteria !== null && <>
      {' · '}{metrics.fastCriteria}/{metrics.totalCriteria} unités proposées sans génération
      {' · '}{metrics.generativeCriteria} analysées en génératif
      {' · '}{metrics.reviewTargets} sous-critère(s) à vérifier
    </>}
  </small>;
}
