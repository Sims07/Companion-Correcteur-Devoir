import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Checkbox, StatusNotice } from '../../shared/ui/design-system/index.ts';
import { MAX_CONFIGURATION_BYTES, type TechnicalConfiguration } from '../ports/configurationTransfer.ts';
import { useBrowserOperations } from './BrowserOperationsContext.tsx';

const IMPORTED = 'compagnon:configuration-imported:v1';
function previousImport() {
  try { return window.sessionStorage.getItem(IMPORTED) === 'true' ? 'Configuration importée. Les réglages sont maintenant actifs.' : ''; }
  catch { return ''; }
}

export function ConfigurationTransferPanel({ importDisabled = false }: { importDisabled?: boolean }) {
  const { configuration } = useBrowserOperations();
  const [includeSecrets, setIncludeSecrets] = useState(false);
  const [selected, setSelected] = useState<TechnicalConfiguration>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(previousImport);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const revision = useRef(0);
  const running = useRef(false);
  const invalidate = useCallback(() => { revision.current++; }, []);
  useEffect(() => {
    try { window.sessionStorage.removeItem(IMPORTED); } catch { /* Optional success notice. */ }
    return invalidate;
  }, [invalidate]);

  function exportFile() {
    setError(''); setMessage('');
    try {
      const data = configuration.exportConfiguration(includeSecrets);
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      try {
        const anchor = document.createElement('a');
        anchor.href = url; anchor.download = `compagnon-configuration-${data.createdAt.slice(0, 10)}.json`;
        document.body.appendChild(anchor); anchor.click(); anchor.remove();
        setMessage('Fichier de configuration téléchargé. Aucun devoir ni aucune copie exportés.');
      } finally { window.setTimeout(() => URL.revokeObjectURL(url), 10_000); }
    } catch { setError('Impossible d’exporter les réglages. Vérifiez les adresses enregistrées.'); }
  }
  function cancel() {
    revision.current++; running.current = false; setBusy(false); setSelected(undefined); setError(''); setMessage('');
    if (input.current) input.current.value = '';
  }
  async function choose(file?: File) {
    if (running.current || !file) return;
    const ticket = ++revision.current; running.current = true; setBusy(true); setSelected(undefined); setError(''); setMessage('');
    try {
      if (file.size > MAX_CONFIGURATION_BYTES) throw new Error('Choisissez un fichier de configuration de moins de 2 Mo, pas une sauvegarde de devoirs.');
      const data = configuration.parseConfiguration(await file.text());
      if (ticket === revision.current) setSelected(data);
    } catch (cause) { if (ticket === revision.current) setError(cause instanceof Error ? cause.message : 'Fichier illisible.'); }
    finally { if (ticket === revision.current) { running.current = false; setBusy(false); if (input.current) input.current.value = ''; } }
  }
  function restore() {
    if (!selected || importDisabled || running.current) return;
    running.current = true; setBusy(true); setError('');
    try {
      configuration.importConfiguration(selected);
      try { window.sessionStorage.setItem(IMPORTED, 'true'); } catch { /* Import is already committed. */ }
      // Explicitly requested reload ensures mounted settings hooks cannot keep stale values.
      window.location.reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Import impossible.');
      running.current = false; setBusy(false);
    }
  }
  const categories = selected && [selected.correction && 'Correction IA', selected.expert && 'Réglages IA du laboratoire',
    selected.profiles?.length && `${selected.profiles.length} profil(s) IA`, selected.voice && 'Dictée et Whisper', selected.scan && 'Adresse du relais de numérisation'].filter(Boolean);
  return <section className="backup-restore-panel" aria-labelledby="technical-configuration-title">
    <div className="backup-restore-heading"><div>
      <h4 id="technical-configuration-title">Configuration technique</h4>
      <p>Transférez vos adresses, ports, modèles et réglages IA ou Whisper sur une autre installation, sans les devoirs ni les notes.</p>
    </div><Button variant="secondary" disabled={busy} onClick={exportFile}>Exporter la configuration</Button></div>
    <Checkbox id="technical-configuration-secrets" checked={includeSecrets} onChange={event => setIncludeSecrets(event.target.checked)}>Inclure les jetons d’accès mémorisés</Checkbox>
    {includeSecrets && <StatusNotice tone="warning">Les jetons inclus seront lisibles dans le fichier JSON. Conservez-le sur un support privé et supprimez-le après le transfert.</StatusNotice>}
    <div className="backup-restore-import">
      <label htmlFor="technical-configuration-file"><strong>Importer une configuration</strong></label>
      <input id="technical-configuration-file" ref={input} type="file" accept=".json,application/json" disabled={busy || importDisabled} onChange={event => void choose(event.target.files?.[0])} />
      {busy && <p role="status">Lecture ou import de la configuration en cours…</p>}
      {importDisabled && <p className="hint">Terminez les opérations en cours avant d’importer une configuration.</p>}
      {selected && <div className="backup-restore-preview" role="status">
        <strong>Configuration reconnue</strong><span>{categories?.join(' · ')}</span>
        {selected.correction?.primary.address && <span>Serveur IA : {selected.correction.primary.address}</span>}
        {selected.voice?.relay && <span>Relais Whisper : {selected.voice.relay}</span>}
        {selected.voice?.lmEndpoint && <span>Modèle de dictée : {selected.voice.lmEndpoint}</span>}
        {selected.scan && <span>Relais QR : {selected.scan.origin}</span>}
        <span>Les réglages présents seront appliqués sur cet appareil. Vos devoirs, copies et notes ne seront pas modifiés.</span>
      </div>}
      {selected && <div className="backup-restore-actions"><Button disabled={busy || importDisabled} onClick={restore}>Importer et recharger</Button><Button variant="secondary" disabled={busy} onClick={cancel}>Annuler</Button></div>}
      {busy && !selected && <Button variant="secondary" onClick={cancel}>Annuler la lecture</Button>}
      {message && <StatusNotice tone="success">{message}</StatusNotice>}{error && <StatusNotice tone="error">{error}</StatusNotice>}
      <small>Les certificats HTTPS restent gérés par macOS. Les jetons de session et les campagnes du laboratoire ne sont pas transférés.</small>
    </div>
  </section>;
}
