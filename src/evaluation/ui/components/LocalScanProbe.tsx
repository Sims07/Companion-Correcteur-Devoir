import { useId, useSyncExternalStore, useState } from 'react';
import { Button, Field, StatusNotice, TextInput } from '../../../shared/ui/design-system/index.ts';
import { scanOrigin, type Pairing, type ScanConnection, type ScanFile, type ScanRelay } from '../../ports/scanRelay.ts';
import { useScanRelay } from '../ScanRelayContext.tsx';

type ProbeState = {
  status: 'idle' | 'checking' | 'ready' | 'pairing' | 'waiting' | 'receiving' | 'received' | 'error';
  message: string;
  pairing?: Pairing;
  file?: ScanFile;
  download?: string;
};
let current: ProbeState = { status: 'idle', message: 'Indiquez l’adresse et le jeton affichés par le relais.' };
const listeners = new Set<() => void>();
let active: { controller: AbortController; connection: ScanConnection; relay: ScanRelay; id?: string } | undefined;
function set(next: ProbeState) {
  current = next;
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
const snapshot = () => current;
function reset() {
  const previous = active;
  active = undefined;
  previous?.controller.abort();
  if (previous?.id) void previous.relay.close(previous.connection, previous.id, false, AbortSignal.timeout(5000)).catch(() => undefined);
  if (current.download) URL.revokeObjectURL(current.download);
  set({ status: 'idle', message: 'Test arrêté. Les fichiers non confirmés expirent sur le relais.' });
}
async function run(relay: ScanRelay, connection: ScanConnection, create: boolean) {
  if (active) return;
  if (current.download) URL.revokeObjectURL(current.download);
  const task = { controller: new AbortController(), connection, relay, id: undefined as string | undefined };
  active = task;
  const { signal } = task.controller;
  const callSignal = () => AbortSignal.any([signal, AbortSignal.timeout(10000)]);
  const alive = () => active === task && !signal.aborted;
  try {
    set({ status: 'checking', message: 'Vérification du relais…' });
    await relay.verify(connection, callSignal());
    if (!alive()) return;
    if (!create) {
      set({ status: 'ready', message: 'Relais accessible. Vous pouvez créer un QR code.' });
      return;
    }
    set({ status: 'pairing', message: 'Création de la session…' });
    const pairing = await relay.pair(connection, callSignal());
    task.id = pairing.id;
    if (!alive()) {
      void relay.close(connection, pairing.id, false, AbortSignal.timeout(5000)).catch(() => undefined);
      return;
    }
    set({ status: 'waiting', pairing, message: 'Scannez le QR code et choisissez un fichier fictif sur votre téléphone.' });
    const deadline = Date.now() + pairing.expiresInSeconds * 1000;
    while (alive() && Date.now() < deadline) {
      const file = await relay.status(connection, pairing.id, callSignal());
      if (!alive()) return;
      if (file) {
        set({ status: 'receiving', message: 'Réception du fichier…' });
        const blob = await relay.receive(connection, pairing.id, file, callSignal());
        if (!alive()) return;
        // Acknowledge only after the browser has actually received all bytes.
        const download = URL.createObjectURL(blob);
        try {
          await relay.close(connection, pairing.id, true, callSignal());
        } catch (error) {
          if (!alive()) { URL.revokeObjectURL(download); return; }
          set({ status: 'received', file, download, message: 'Fichier reçu. Le relais n’a pas confirmé le nettoyage ; la session expirera automatiquement.' });
          return;
        }
        if (!alive()) { URL.revokeObjectURL(download); return; }
        set({ status: 'received', file, download, message: 'Fichier reçu. Le relais a été vidé.' });
        return;
      }
      await new Promise(resolve => setTimeout(resolve, 750));
    }
    if (alive()) throw new Error('Session expirée. Créez un nouveau QR code.');
  } catch (error) {
    if (alive()) {
      if (task.id) void relay.close(connection, task.id, false, AbortSignal.timeout(5000)).catch(() => undefined);
      set({ status: 'error', message: error instanceof Error ? error.message + ' Vérifiez l’adresse, le certificat HTTPS et l’accès réseau local.' : 'Le transfert a échoué.' });
    }
  } finally {
    if (active === task) active = undefined;
  }
}

/** Laboratory-only pilot. A navigation does not cancel the in-memory session. */
export function LocalScanProbe() {
  const relay = useScanRelay();
  const state = useSyncExternalStore(subscribe, snapshot);
  const [address, setAddress] = useState('');
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const addressId = useId();
  const tokenId = useId();
  const busy = ['checking','pairing','waiting','receiving'].includes(state.status);
  function start(create: boolean) {
    try {
      const origin = scanOrigin(address);
      if (create && !token.trim()) throw new Error('Saisissez le jeton affiché par le relais.');
      setError('');
      void run(relay, { origin, token: token.trim() }, create);
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Adresse invalide.'); }
  }
  return <details>
    <summary>Transfert depuis un smartphone (relais local)</summary>
    <p>Testez un PDF ou une photo fictive depuis votre iPhone. Les copies du carnet ne sont pas modifiées.</p>
    <Field label="Adresse HTTPS du relais" htmlFor={addressId}>
      <TextInput id={addressId} value={address} placeholder="https://mac-mini.local:8443" disabled={busy} onChange={event => setAddress(event.target.value)} />
    </Field>
    <Field label="Jeton du relais" htmlFor={tokenId}>
      <TextInput id={tokenId} type="password" autoComplete="off" value={token} disabled={busy} onChange={event => setToken(event.target.value)} />
    </Field>
    <Button variant="secondary" disabled={busy} onClick={() => start(false)}>Vérifier le relais</Button>{' '}
    <Button disabled={busy} onClick={() => start(true)}>Créer un QR code</Button>{' '}
    {busy && <Button variant="secondary" onClick={reset}>Arrêter</Button>}
    <StatusNotice tone={error || state.status === 'error' ? 'error' : state.status === 'received' || state.status === 'ready' ? 'success' : 'info'}>
      {error || state.message}
    </StatusNotice>
    {state.pairing && <div>
      <img alt="QR code d’appairage du smartphone" src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(state.pairing.qrSvg)} width={256} height={256} />
      <p><a href={state.pairing.phoneUrl} target="_blank" rel="noreferrer">Ouvrir la page d’envoi</a> · valable 5 minutes</p>
    </div>}
    {state.file && state.download && <div>
      <p>{state.file.name} · {state.file.size.toLocaleString('fr-FR')} octets</p>
      <a href={state.download} download={state.file.name}>Télécharger le fichier reçu</a>{' '}
      <Button variant="secondary" onClick={reset}>Effacer le résultat</Button>
    </div>}
  </details>;
}
