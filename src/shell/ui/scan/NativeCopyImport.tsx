import { useEffect, useRef, useState } from 'react';
import { Button, StatusNotice } from '../../../shared/ui/design-system/index.ts';
import { abortNativeScan, requestNativeScan, supportsNativeScan, supportsScanMenu } from './nativeScanBridge.ts';

/** One native scan = one student PDF. Import through the same existing queue. */
export function NativeCopyImport({ disabled, onImport, onBusyChange }: { disabled: boolean; onBusyChange: (busy: boolean) => void; onImport: (files: File[]) => Promise<boolean> }) {
  const [phase, setPhase] = useState<'idle' | 'waiting' | 'importing' | 'success' | 'failed'>('idle');
  const [message, setMessage] = useState('');
  const active = useRef<string | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; if (active.current) abortNativeScan(active.current); active.current = null; };
  }, []);
  if (!supportsNativeScan()) return null;
  const busy = phase === 'waiting' || phase === 'importing';
  async function start(button: DOMRect) {
    if (disabled || active.current) return;
    const id = crypto.randomUUID();
    active.current = id;
    onBusyChange(true);
    setPhase('waiting');
    setMessage(supportsScanMenu()
      ? 'Choisissez « Scanner des documents », puis enregistrez la copie sur l’iPhone.'
      : 'Dans Fichier → Importer depuis l’iPhone, choisissez Scanner des documents, puis Enregistrer sur l’iPhone.');
    try {
      const file = await requestNativeScan(id, button);
      if (!mounted.current || active.current !== id) return;
      setPhase('importing'); setMessage('Import de la copie en cours…');
      const imported = await onImport([file]);
      if (!mounted.current || active.current !== id) return;
      setPhase(imported ? 'success' : 'failed');
      setMessage(imported ? 'Copie importée sans lancer l’IA.' : 'La copie n’a pas été ajoutée. Vérifiez le devoir puis réessayez.');
    } catch (error) {
      if (!mounted.current || active.current !== id) return;
      setPhase('failed'); setMessage(error instanceof Error ? error.message : 'Numérisation impossible.');
    } finally { if (active.current === id) { active.current = null; if (mounted.current) onBusyChange(false); } }
  }
  return <section className="teacher-copy-intake-phone" aria-label="Scanner depuis l’iPhone">
    <Button variant="secondary" disabled={disabled || busy} aria-haspopup={supportsScanMenu() ? 'menu' : undefined} onClick={event => void start(event.currentTarget.getBoundingClientRect())}>Scanner depuis l’iPhone</Button>
    {phase === 'waiting' && <Button variant="quiet" onClick={() => abortNativeScan(active.current ?? undefined)}>Annuler</Button>}
    {message && <StatusNotice tone={phase === 'failed' ? 'error' : phase === 'success' ? 'success' : 'info'}>{message}</StatusNotice>}
  </section>;
}
