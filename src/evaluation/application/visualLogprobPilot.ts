import type { ImageInput } from '../../shared/domain/imageInput.ts';
import { unavailableLogprobDecision, type LogprobTarget, type LogprobPilotRow } from '../domain/visualLogprobDecision.ts';
import { localLogprobEndpoint } from '../../shared/domain/hybridVisualLogprobs.ts';
import type { LogprobSettings, VisualLogprobProbe } from '../../shared/ports/visualLogprobProbe.ts';
export { localLogprobEndpoint } from '../../shared/domain/hybridVisualLogprobs.ts';
export type { LogprobSettings } from '../../shared/ports/visualLogprobProbe.ts';

export interface LogprobPilotCase {
  id: string;
  images: readonly ImageInput[];
  context: string;
  gold: Record<string, LogprobPilotRow['expected']>;
}

/** Sequential by design: one model, one independent query per target.
 * Do not silently retry incompatible servers with another API or a different prompt. */
export async function runVisualLogprobPilot(settings: LogprobSettings, cases: readonly LogprobPilotCase[],
  targets: readonly LogprobTarget[], signal: AbortSignal, onRow: (row: LogprobPilotRow) => void,
  probeVisualLogprobs: VisualLogprobProbe) {
  if (!localLogprobEndpoint(settings)) throw new Error('Profil Responses local non compatible.');
  for (const item of cases) {
    for (const target of targets) {
      signal.throwIfAborted();
      const expected = item.gold[target.key];
      if (!expected) throw new Error('Référence manquante pour ' + target.key);
      const start = performance.now();
      let decision;
      try {
        decision = await probeVisualLogprobs(settings, item.images, target, item.context, signal);
      } catch {
        signal.throwIfAborted();
        // Do not expose raw server payloads, URL, credential or copied text in reports.
        decision = unavailableLogprobDecision('Réponse réseau ou JSON inexploitable');
      }
      signal.throwIfAborted();
      onRow({ ...decision, caseId: item.id, targetKey: target.key, expected, durationMs: performance.now() - start });
      // A failed transport/capability is a blocking issue, not 94 more requests.
      // An inconsistent numeric distribution may still provide a separate
      // relative observation for research. Never promote it to a verdict.
      if (decision.status === 'unavailable' && !decision.relativeObservation) throw new Error('Essai suspendu : ' + decision.reason);
    }
  }
}
