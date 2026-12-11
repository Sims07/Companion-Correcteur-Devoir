import { useSyncExternalStore } from 'react';
import { Button } from '../../shared/ui/design-system/index.ts';
import { armVoiceInterpretationTrace, clearVoiceInterpretationTrace, readVoiceInterpretationTrace,
  subscribeVoiceInterpretationTrace, type VoiceTraceOutcome } from '../../shared/ports/voiceInterpretationTrace.ts';

const outcomes: Record<VoiceTraceOutcome, string> = {
  pending: 'Parcours en cours.',
  'validation-failed': 'Proposition non validée localement. Aucune note modifiée.',
  failed: 'Parcours interrompu par une erreur. Aucune note modifiée.',
  'no-change': 'La proposition ne modifie aucune note.',
  proposal: 'Aperçu prêt. Aucune note enregistrée à ce stade.',
  applied: 'Commandes validées : notes enregistrées dans le Carnet.',
  'partially-applied': 'Notes valides enregistrées. Les notes hors barème n’ont pas été modifiées.',
  'copy-opened': 'Copie ouverte sans changement de note.',
  'diagnostic-only': 'Test LM Studio uniquement : aucune note modifiée.',
  rejected: 'Aperçu refusé : aucune note modifiée.',
  abandoned: 'Carnet quitté sans appliquer la proposition.',
  cancelled: 'Opération annulée : aucune note modifiée.',
  'save-failed': 'La validation a réussi, mais l’enregistrement a échoué.',
  undone: 'La dernière dictée a été annulée dans le Carnet.',
};

export function VoiceNetworkTracePanel() {
  const state = useSyncExternalStore(subscribeVoiceInterpretationTrace, readVoiceInterpretationTrace);
  const trace = state.kind === 'trace' ? state.trace : null;
  const exchange = trace?.exchange;
  const busy = state.kind === 'armed' || trace?.outcome === 'pending';
  const status = state.kind === 'armed'
    ? state.mode === 'normal'
      ? 'Capture prête. Retournez au Carnet pour dicter ou interpréter un texte.'
      : 'Capture prête. La prochaine interprétation sera forcée via LM Studio, sans enregistrer de notes.'
    : trace ? outcomes[trace.outcome] : 'Aucune capture active.';

  return <details className="network-voice-trace" open={state.kind !== 'off' ? true : undefined}>
    <summary>Dictée · échange LM Studio</summary>
    <h3>Parcours de la dictée</h3>
    <ol>
      <li><strong>Whisper</strong> reçoit l’extrait micro, la langue et un court exemple de dictée de notes. Il renvoie du texte. Sans micro, aucun appel Whisper.</li>
      <li><strong>Companion</strong> interprète localement certaines listes de notes et rectifications explicites. Sinon, <strong>LM Studio</strong> reçoit le texte, la copie active, les noms et identifiants des copies et les questions du barème (dont leurs maximums), sans audio ni notes précédentes.</li>
      <li><strong>Companion</strong> contrôle la copie, les questions et les points. Les notes valides sont saisies directement, sauf en mode de diagnostic forcé.</li>
    </ol>
    <p>La capture est limitée au prochain parcours de cet onglet. Utilisez des données fictives : des noms, notes et transcriptions peuvent s’afficher.
      La trace ne contient pas l’enregistrement audio, les en-têtes ou les jetons connus et n’est ni sauvegardée ni exportée.</p>
    <div className="network-inspector-actions">
      <Button variant="secondary" disabled={busy} onClick={() => armVoiceInterpretationTrace('normal')}>Capturer le prochain parcours normal</Button>
      <Button variant="secondary" disabled={busy} onClick={() => armVoiceInterpretationTrace('force-lm')}>Capturer la prochaine interprétation</Button>
      <Button variant="secondary" disabled={state.kind === 'off'} onClick={clearVoiceInterpretationTrace}>Effacer la trace de dictée</Button>
    </div>
    <p>« Capturer la prochaine interprétation » force LM Studio pour ce test, même si Companion pourrait traiter la phrase seul.</p>
    <p role="status">{status}</p>
    {trace && <>
      <section aria-label="Transcription de la dictée">
        <h3>1. Entrée et transcription</h3>
        <p>{trace.source === 'manual' ? 'Texte saisi ou corrigé dans le Carnet. Whisper non appelé.'
          : trace.audio ? `POST /v1/audio/transcriptions · ${trace.audio.type} · ${trace.audio.bytes} octets · langue : ${trace.audio.language}${trace.audio.httpStatus === null ? '' : ' · HTTP ' + trace.audio.httpStatus}`
          : 'Entrée micro. Aucun extrait envoyé pour le moment.'}</p>
        {trace.audio?.prompt && <Detail title="Contexte envoyé à Whisper" value={trace.audio.prompt} />}
        {trace.audio?.prompt === null && <p>Relais ancien : transcription effectuée sans le contexte de notation.</p>}
        {trace.transcript !== null && <Detail title="Texte retourné par Whisper" value={trace.transcript} />}
        {trace.input !== null && <Detail title="Texte utilisé pour l’interprétation" value={trace.input} />}
      </section>
      <section aria-label="Interprétation de la dictée">
        <h3>2. Interprétation</h3>
        {trace.localRule && <p>LM Studio non appelé. {trace.localRule === 'scores' ? 'Companion a reconnu des notes explicites.'
          : trace.localRule === 'revision' ? 'Companion a reconnu une rectification explicite.'
          : trace.localRule === 'over-limit' ? 'Companion a détecté une note supérieure au barème.'
          : 'Companion a demandé de lever une ambiguïté locale.'}</p>}
        {!trace.localRule && !exchange && <p>Aucune requête envoyée à LM Studio.</p>}
        {exchange && <>
          <p>POST /v1/chat/completions{exchange.status === null ? '' : ' · HTTP ' + exchange.status}{trace.mode === 'force-lm' ? ' · Appel forcé pour le diagnostic' : ' · Interprétation via LM Studio'}</p>
          <p>{exchange.stage === 'pending' ? 'En attente de LM Studio…' : exchange.stage === 'received' ? 'Réponse reçue, analyse du JSON…'
            : exchange.stage === 'decoded' ? 'JSON décodé. Le contrôle des notes est distinct.' : 'L’appel ou le décodage a échoué.'}</p>
          <Detail title="Payload envoyé à LM Studio" value={format(exchange.payload)} />
          {exchange.response !== null && <Detail title="Réponse brute de LM Studio" value={exchange.response} />}
        </>}
      </section>
      <section aria-label="Contrôle local des notes">
        <h3>3. Contrôle et application dans Companion</h3>
        <p>{outcomes[trace.outcome]}</p>
        {trace.detail && <p>{trace.detail}</p>}
      </section>
    </>}
  </details>;
}
function Detail({ title, value }: { title: string; value: string }) {
  return <section className="network-detail-section">
    <h4>{title}</h4>
    <pre tabIndex={0} aria-label={title}>{value}</pre>
  </section>;
}
function format(raw: string): string {
  try { return JSON.stringify(JSON.parse(raw), null, 2); } catch { return raw; }
}
