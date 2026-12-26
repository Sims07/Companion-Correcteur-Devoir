import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { Button, Field, StatusNotice, TextInput } from '../../../shared/ui/design-system/index.ts';
import { scanOrigin } from '../../../evaluation/ports/scanRelay.ts';
import { useScanRelay } from '../../../evaluation/ui/ScanRelayContext.tsx';
import { beginScanBatch, getScanBatchState, getScanConnection, importScanBatch, isScanBusy, stopScanBatch, subscribeScanBatch } from './scanBatchTask.ts';

export function useScanBatchState() { return useSyncExternalStore(subscribeScanBatch, getScanBatchState); }
export function PhoneCopyImport({ assignmentId, title, disabled, onImport }: { assignmentId: string; title: string; disabled: boolean; onImport: (files: File[]) => Promise<boolean> }) {
  const relay = useScanRelay().batch;
  const state = useScanBatchState();
  const [expanded, setExpanded] = useState(false);
  const [address, setAddress] = useState(() => getScanConnection().origin);
  const [token, setToken] = useState(() => getScanConnection().token);
  const [error,setError] = useState('');
  const addressId = useId(), tokenId = useId();
  const busy = isScanBusy(state);
  const mine = state.assignmentId === assignmentId;
  useEffect(() => {
    if (mine && state.phase === 'ready' && !disabled) void importScanBatch(assignmentId, onImport);
  }, [mine,state.phase,disabled,assignmentId,onImport]);
  function start() {
    if (!relay || disabled || busy) return;
    try {
      const origin=scanOrigin(address);
      if (!token.trim()) throw new Error('Indiquez le jeton du relais.');
      setError('');
      void beginScanBatch(relay, {origin,token:token.trim()}, assignmentId,title);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Adresse invalide.'); }
  }
  if (!relay) return null;
  return <section className="teacher-copy-intake-phone" aria-label="Import depuis un téléphone">
    {!expanded && !(busy && mine) && <Button variant="secondary" disabled={disabled || busy} onClick={() => setExpanded(true)}>Importer depuis mon téléphone</Button>}
    {busy && !mine && <StatusNotice tone="info">Transfert en cours pour {state.title}. Retournez à ce devoir pour le suivre.</StatusNotice>}
    {(expanded || (busy && mine)) && <>
      <p>Un QR code pour ce devoir. Sélectionnez un PDF par étudiant sur votre téléphone.</p>
      {!busy && <>
        <Field label="Adresse HTTPS du relais" htmlFor={addressId}><TextInput id={addressId} value={address} onChange={event=>setAddress(event.target.value)} placeholder="https://mac-mini.local:9443" /></Field>
        <Field label="Jeton du relais" htmlFor={tokenId}><TextInput id={tokenId} type="password" autoComplete="off" value={token} onChange={event=>setToken(event.target.value)} /></Field>
        <Button disabled={disabled} onClick={start}>Créer le QR code</Button>{' '}<Button variant="quiet" onClick={()=>setExpanded(false)}>Fermer</Button>
      </>}
      {mine && state.pairing && <div><img alt="QR code d’import des copies" width={256} height={256} src={'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(state.pairing.qrSvg)} /><p><a href={state.pairing.phoneUrl} target="_blank" rel="noreferrer">Ouvrir la page d’envoi</a> · valable 15 minutes</p></div>}
      {mine && busy && state.phase !== 'importing' && <Button variant="secondary" onClick={stopScanBatch}>Annuler le transfert</Button>}
      {(error || (mine && state.message)) && <StatusNotice tone={error || state.phase === 'failed' ? 'error' : state.phase === 'success' ? 'success':'info'}>{error || state.message}</StatusNotice>}
    </>}
  </section>;
}
