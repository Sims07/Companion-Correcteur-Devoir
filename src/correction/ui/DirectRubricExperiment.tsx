import { useEffect, useRef, useState } from 'react';
import { FilePicker } from '../../shared/ui/components/FilePicker.tsx';
import { Button, StatusNotice } from '../../shared/ui/design-system/index.ts';
import { summarizeDirectRubric, type DirectRubricPage } from '../domain/directRubricRead.ts';
import type { GradingModelSettings } from '../ports/aiProvider.ts';
import type { GradingModelGateway } from '../ports/correctionWorkspace.ts';

const points = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 8 });

export function DirectRubricExperiment({ read, settings, disabled }: {
  read: NonNullable<GradingModelGateway['readRubricPdfDirectly']>;
  settings: GradingModelSettings;
  disabled: boolean;
}) {
  const request = useRef<AbortController | null>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [started, setStarted] = useState<number | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [pages, setPages] = useState<DirectRubricPage[]>([]);
  useEffect(() => () => { const active = request.current; request.current = null; active?.abort(); }, []);
  useEffect(() => {
    if (started === null) return;
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [started]);
  async function run(file: File | undefined) {
    if (!file || disabled || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setError(''); setStatus('Lecture du fichier original…'); setBusy(true); setSeconds(0); setStarted(Date.now());
    try {
      const result = await read(file, settings, controller.signal, () => setStatus('PDF envoyé au modèle. Réponse en attente…'));
      controller.signal.throwIfAborted();
      setPages(result);
      setStatus('Résultat de l’essai. Le barème du devoir n’a pas changé.');
    } catch (cause) {
      if (request.current !== controller) return;
      if (controller.signal.aborted) setStatus('Essai arrêté. Le barème du devoir n’a pas changé.');
      else { setStatus(''); setError(cause instanceof Error ? cause.message : 'L’essai n’a pas abouti.'); }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
        setStarted(null);
      }
    }
  }
  const summary = summarizeDirectRubric(pages);
  const totalWithBonus = summary.regularTotal + summary.bonusTotal;
  const printedMismatch = summary.printedTotal !== null && Math.abs(summary.printedTotal - summary.regularTotal) > 0.0001 &&
    Math.abs(summary.printedTotal - totalWithBonus) > 0.0001;
  return <details>
    <summary>Essayer avec le PDF original</summary>
    <p className="hint">Envoie le fichier tel quel au modèle de vision configuré. L’essai affiche sa lecture sans remplacer le barème.</p>
    <FilePicker id="rubric-original-pdf" accept="application/pdf,.pdf" compact disabled={disabled || busy}
      title="Tester le PDF original" description="PDF · 20 Mo maximum" actionLabel="Choisir le PDF"
      onFilesSelected={files => { void run(files?.[0]); }} />
    <p role="status">{status}{busy ? ` (${seconds} s)` : ''}</p>
    {busy && <Button variant="secondary" onClick={() => request.current?.abort()}>Arrêter l’essai</Button>}
    {error && <StatusNotice tone="error">{error}</StatusNotice>}
    {pages.length > 0 && <section aria-label="Résultat du test PDF original">
      <p><strong>{summary.rows.length} ligne(s) · {points.format(summary.regularTotal)} pts hors bonus</strong>
        {summary.bonusTotal !== 0 ? ` · Bonus : ${points.format(summary.bonusTotal)} pts` : ''}
        {summary.printedTotal !== null ? ` · Total imprimé lu : ${points.format(summary.printedTotal)} pts` : ''}</p>
      {(summary.conflictingTotals || printedMismatch || summary.unresolvedRows > 0) &&
        <StatusNotice tone="warning">Les maxima retournés ou le total imprimé sont à vérifier avant de réutiliser cette lecture.</StatusNotice>}
      {pages.some(page => page.warnings.length > 0) && <ul>
        {pages.flatMap(page => page.warnings.map((warning, index) => <li key={`${page.page}-${index}`}>Page {page.page} : {warning}</li>))}
      </ul>}
      <ol aria-label="Lignes reconnues">
        {summary.rows.map((row, index) => <li key={`${row.page}-${index}`}>
          <strong>{row.label}</strong> · {row.points === null ? 'Points non lus' : `${points.format(row.points)} pt`}{row.bonus ? ' (bonus)' : ''}
          <div className="hint">{[`Page ${row.page}`, row.number ? `N° ${row.number}` : '', row.section, row.group].filter(Boolean).join(' · ')}</div>
        </li>)}
      </ol>
    </section>}
  </details>;
}
