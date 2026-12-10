import { useSyncExternalStore } from 'react';
import { Button } from '../../shared/ui/design-system/index.ts';
import { armVoiceInterpretationTrace, clearVoiceInterpretationTrace, readVoiceInterpretationTrace,
  subscribeVoiceInterpretationTrace } from '../../shared/ports/voiceInterpretationTrace.ts';

export function VoiceNetworkTracePanel() {
  const state = useSyncExternalStore(subscribeVoiceInterpretationTrace, readVoiceInterpretationTrace);
  const trace = state.kind === 'trace' ? state.trace : null;
  const status = state.kind === 'armed' ? 'Capture prête. Retournez au Carnet puis cliquez sur « Interpréter le texte ».'
    : trace?.stage === 'pending' ? 'En attente de LM Studio…'
    : trace?.stage === 'received' ? 'Réponse reçue, analyse du JSON…'
    : trace?.stage === 'decoded' ? 'JSON décodé. La vérification des notes se fait ensuite dans le Carnet.'
    : trace?.stage === 'failed' ? 'L’appel ou le décodage a échoué. Consultez la réponse si elle est disponible.'
    : 'Aucune capture active.';
  return <details className="network-technical-diagnostics" open={state.kind !== 'off' ? true : undefined}>
    <summary>Dictée · échange LM Studio</summary>
    <p>La prochaine interprétation passera par LM Studio, même si le Carnet peut traiter le texte seul.
      Utilisez des données fictives : l’échange peut contenir des noms et des notes. Aucune sauvegarde ni export de cette trace.</p>
    <div className="network-inspector-actions">
      <Button variant="secondary" disabled={state.kind === 'armed' || trace?.stage === 'pending' || trace?.stage === 'received'}
        onClick={armVoiceInterpretationTrace}>Capturer la prochaine interprétation</Button>
      <Button variant="secondary" disabled={state.kind === 'off'} onClick={clearVoiceInterpretationTrace}>Effacer la trace de dictée</Button>
    </div>
    <p role="status">{status}</p>
    {trace && <>
      <p>POST /v1/chat/completions{trace.status === null ? '' : ' · HTTP ' + trace.status}</p>
      <section className="network-detail-section">
        <h3>Payload envoyé à LM Studio</h3>
        <pre tabIndex={0} aria-label="Payload envoyé à LM Studio">{format(trace.payload)}</pre>
      </section>
      {trace.response !== null && <section className="network-detail-section">
        <h3>Réponse brute de LM Studio</h3>
        <pre tabIndex={0} aria-label="Réponse brute de LM Studio">{trace.response}</pre>
      </section>}
    </>}
  </details>;
}
function format(raw: string): string {
  try { return JSON.stringify(JSON.parse(raw), null, 2); } catch { return raw; }
}
