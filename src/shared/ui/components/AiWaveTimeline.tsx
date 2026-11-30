import type { AiWave, ScheduledAiCall } from '../../domain/aiCallScheduling.ts';

const callLabels = {
  readiness: 'Vérification', parent: 'Contexte mère', decision: 'Décision', generation: 'Correction',
  fallback: 'Repli génératif', zoom: 'Zoom', repair: 'Réparation JSON', retry: 'Nouvelle tentative',
};

export function AiCallTimeline({ calls, beginning = Math.min(...calls.map(call => call.startedAt ?? call.enqueuedAt)),
  span = Math.max(1, ...calls.map(call => (call.finishedAt ?? call.enqueuedAt) - beginning)) }: {
  calls: readonly ScheduledAiCall[]; beginning?: number; span?: number;
}) {
  return <ul aria-label="Appels IA">{calls.map((call, index) => {
    const scope = call.scope;
    const start = call.startedAt ?? call.enqueuedAt;
    const duration = call.finishedAt === undefined ? 0 : call.finishedAt - start;
    const offset = (start - beginning) / span * 100;
    return <li key={index}>
      {scope && <>Critère {scope.criterionPosition + 1}{scope.subcriterionPosition !== undefined && scope.subcriterionPosition >= 0
        ? ' · sous-critère ' + (scope.subcriterionPosition + 1) : ''} · </>}
      {callLabels[call.kind]}{call.outcome === 'failed' ? ' · échec' : call.outcome === 'cancelled' ? ' · annulé' : ''}
      {call.startedAt !== undefined && <>
        {' · ' + (start - call.enqueuedAt) + ' ms en file · ' + duration + ' ms d’appel'}
        {' · prefill ' + (call.prefillMs === undefined ? 'indisponible' : Math.round(call.prefillMs) + ' ms')}
        {call.ttftMs !== undefined && ' · premier token à ' + Math.round(call.ttftMs) + ' ms'}
        {call.generationMs !== undefined ? ' · génération déclarée ' + Math.round(call.generationMs) + ' ms'
          : call.observedOutputSpanMs !== undefined && ' · premiers à derniers tokens observés ' + Math.round(call.observedOutputSpanMs) + ' ms'}
        {call.interruptionMs?.length ? ' · ' + call.interruptionMs.length + ' écart(s) entre tokens ≥ 500 ms' : ''}
        <div aria-hidden="true" style={{ height: 6, borderRadius: 4, marginInlineStart: offset + '%',
          width: Math.min(100 - offset, Math.max(1, duration / span * 100)) + '%',
          backgroundColor: 'hsl(' + ((scope?.criterionPosition ?? 0) * 83 + 200) % 360 + ' 60% 45%)' }} />
      </>}
    </li>;
  })}</ul>;
}

export function AiWaveTimeline({ waves }: { waves: readonly AiWave[] }) {
  const beginning = waves[0]?.startedAt ?? 0;
  const span = Math.max(1, ...waves.map(wave => (wave.finishedAt ?? wave.startedAt) - beginning));
  return <ol aria-label="Vagues IA">
    {waves.map(wave => <li key={wave.number}>
      <strong>Vague {wave.number}</strong> · {wave.calls.length}/{wave.capacity} appels
      {wave.finishedAt === undefined ? ' en cours' : ' · barrière atteinte après ' + (wave.finishedAt - wave.startedAt) + ' ms'}
      <AiCallTimeline calls={wave.calls} beginning={beginning} span={span} />
    </li>)}
  </ol>;
}
