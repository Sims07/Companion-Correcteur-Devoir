import { useEffect, useRef, useState } from 'react';
import { Button, DesignSystemSelect, Dialog, StatusNotice } from '../../shared/ui/design-system/index.ts';
import { readScaleJustificationSummary } from '../domain/scaleJustification.ts';
import type { Notebook } from '../domain/voiceNotebook.ts';
import type { ScalePdfPort } from '../ports/scaleJustification.ts';

export function ScaleJustificationExport({ notebook, title, exportPdf }: { notebook: Notebook; title: string; exportPdf: ScalePdfPort }) {
  const history = notebook.scaleJustifications ?? [];
  const [open, setOpen] = useState(false);
  const summary = readScaleJustificationSummary(notebook);
  const [version, setVersion] = useState(-1);
  const [copyId, setCopyId] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const task = useRef<AbortController | null>(null);
  useEffect(() => () => task.current?.abort(), []);
  const snapshot = version === -1 ? summary?.snapshot : history[version];
  const comparison = version === -1 && summary ? (summary.initialKnown ? 'initial-final' as const : 'earliest-final' as const) : undefined;
  const copies = notebook.copies.filter(copy => snapshot?.copies.some(saved => saved.id === copy.id));
  const selected = copies.filter(copy => !copyId || copy.id === copyId);
  function stop() {
    task.current?.abort();
    task.current = null;
    setBusy(false);
  }
  async function download(mode: 'rubric' | 'copies') {
    if (!snapshot || task.current || (mode === 'copies' && !selected.length)) return;
    const controller = new AbortController();
    task.current = controller;
    setBusy(true);
    setMessage(null);
    try {
      const blob = await exportPdf({ title, snapshot, mode, comparison, copies: mode === 'copies' ? selected : [] }, controller.signal);
      controller.signal.throwIfAborted();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = mode === 'rubric' ? 'modification-bareme.pdf' : copyId ? 'justificatif-note.pdf' : 'justificatifs-notes.pdf';
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      setMessage({ tone: 'success', text: 'Le PDF est prêt à imprimer.' });
    } catch (error) {
      if (!controller.signal.aborted) setMessage({ tone: 'error', text: error instanceof Error ? error.message : 'Le PDF n’a pas pu être créé. Réessayez.' });
    } finally {
      if (task.current === controller) stop();
    }
  }
  if (!summary) return null;
  return <>
    <Button variant="outline" onClick={() => {
      setVersion(-1); setCopyId(''); setMessage(null); setOpen(true);
    }}>Justificatifs du barème</Button>
    {open && snapshot && <Dialog title="Justificatifs du barème" size="wide" onClose={() => { stop(); setOpen(false); }}
      subtitle="Documents imprimables à partir des notes enregistrées lors de la validation."
      actions={<Button variant="secondary" onClick={() => { stop(); setOpen(false); }}>Fermer</Button>}>
      <section className="voice-notebook-panel" aria-busy={busy}>
        <label>Comparaison du barème
          <DesignSystemSelect value={version} disabled={busy} onChange={event => {
            setVersion(Number(event.target.value)); setCopyId(''); setMessage(null);
          }}>
            <option value={-1}>{summary.initialKnown ? 'Barème initial → barème final' : 'Premier état conservé → barème final'}</option>
            {history.map((item, index) => <option key={index} value={index}>{new Date(item.date).toLocaleString('fr-FR')} · {index === history.length - 1 ? 'Dernier ajustement' : 'Ajustement précédent ' + (index + 1)}</option>)}
          </DesignSystemSelect>
        </label>
        <p>Par défaut, le justificatif compare le premier et le dernier état validés. Les cinq dernières étapes restent consultables séparément. Les notes saisies ou corrigées après la dernière validation ne sont pas incluses.</p>
        {comparison === 'earliest-final' && <StatusNotice tone="info">L’état initial exact n’est plus disponible ou la structure du barème a changé. Seul le premier état comparable conservé est présenté ; aucune note ancienne n’est reconstituée.</StatusNotice>}
        <h3>Barème commun</h3>
        <p>Les deux barèmes comparés, sans nom ni note d’élève.</p>
        <Button disabled={busy} onClick={() => void download('rubric')}>Télécharger le barème (PDF)</Button>
        <h3>Notes par copie</h3>
        {copies.length ? <>
          <label>Copie
            <DesignSystemSelect value={copyId} disabled={busy} onChange={event => { setCopyId(event.target.value); setMessage(null); }}>
              <option value="">Toutes les copies · usage enseignant</option>
              {copies.map(copy => <option value={copy.id} key={copy.id}>{copy.label}</option>)}
            </DesignSystemSelect>
          </label>
          <p>Une fiche par élève, avec les points et les maximums avant et après. Ne distribuez que la fiche de l’élève concerné.</p>
          <Button disabled={busy || !selected.length} onClick={() => void download('copies')}>Télécharger {copyId ? 'la fiche élève' : 'les fiches élèves'} (PDF)</Button>
        </> : <p>Aucune copie notée lors de cet ajustement.</p>}
        {busy && <><StatusNotice tone="info">Préparation du PDF…</StatusNotice><Button variant="quiet" onClick={stop}>Arrêter</Button></>}
        {message && <StatusNotice tone={message.tone}>{message.text}</StatusNotice>}
      </section>
    </Dialog>}
  </>;
}
