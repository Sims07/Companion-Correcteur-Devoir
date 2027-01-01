import { useEffect, useId, useRef, useState } from 'react';
import { Button, Checkbox, Field, StatusNotice, TextInput } from '../../shared/ui/design-system/index.ts';
import type { VoiceNotebookConnection } from '../ports/voiceNotebook.ts';
import type { Notebook } from '../domain/voiceNotebook.ts';
import { automaticWorkbookPlan, planWorkbookWrites, workbookCandidates, workbookTargets } from '../domain/voiceNotebookWorkbook.ts';
import type { VoiceNotebookWorkbookPort, VoiceWorkbook } from '../ports/voiceNotebookWorkbook.ts';

const badFile = 'Classeur illisible ou non pris en charge. Choisissez un fichier .xlsx non protégé (5 Mo maximum).';
const acceptedSize = 5 * 1024 * 1024;
type Ready = { bytes: Uint8Array; filename: string; summary: string; revision: number; details: string[] };

export function VoiceNotebookWorkbook({ pendingCopies = 0, onCopies, notebook, connection, port, excelRequest, visible }: { pendingCopies?: number; onCopies?: () => void; excelRequest?: boolean; visible?: boolean; notebook: Notebook; connection?: VoiceNotebookConnection; port: VoiceNotebookWorkbookPort }) {
  const title = useId();
  const task = useRef<AbortController | null>(null);
  useEffect(() => () => task.current?.abort(), []);
  const [expanded, setExpanded] = useState(Boolean(excelRequest));
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!visible || !excelRequest) return;
    setExpanded(true);
    panel.current?.scrollIntoView({ block: 'start' });
    panel.current?.focus({ preventScroll: true });
  }, [excelRequest, visible]);
  const [updateExisting, setUpdateExisting] = useState(false);
  const [busy, setBusy] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const [issue, setIssue] = useState('');
  const [status, setStatus] = useState('');
  const [source, setSource] = useState<{ file: string; book: VoiceWorkbook }>();
  const [ready, setReady] = useState<Ready>();
  const stale = ready && ready.revision !== notebook.revision;

  useEffect(() => {
    if (!busy) return;
    const start = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [busy]);

  function stop() {
    task.current?.abort();
    task.current = null;
    setBusy('');
  }

  async function run(file?: File) {
    if (task.current || (!file && !source)) return;
    setStatus('');
    setIssue('');
    setReady(undefined);
    if (!connection) { setIssue('Choisissez un modèle LM Studio dans Réglages IA → Dictée.'); return; }
    if (file) {
      setSource(undefined);
      if (!/\.xlsx$/i.test(file.name) || file.size > acceptedSize) { setIssue(badFile); return; }
    }
    const job = new AbortController();
    task.current = job;
    setElapsed(0);
    setBusy(file ? 'Lecture du classeur…' : 'Analyse du classeur par LM Studio…');
    try {
      let workbook = source;
      if (file) {
        try {
          const bytes = new Uint8Array(await file.arrayBuffer());
          job.signal.throwIfAborted();
          workbook = { file: file.name, book: await port.open(bytes, job.signal) };
        } catch { throw new Error(badFile); }
        job.signal.throwIfAborted();
        setSource(workbook);
      }
      if (!workbook) return;
      const { book } = workbook;
      const candidates = workbookCandidates(book.sheets, notebook).slice(0, 20);
      if (!candidates.length) throw new Error('Aucun tableau de notes détecté. Le classeur doit avoir une colonne Élève, Copie, Nom ou Identifiant, ou une feuille vide.');
      if (notebook.questions.length > 100) throw new Error('Le remplissage automatique est limité à 100 questions.');
      if (!notebook.copies.some(copy => Object.values(copy.points).some(Number.isFinite))) throw new Error('Aucune note n’a encore été saisie pour ce devoir.');
      setBusy('Analyse du classeur par LM Studio…');
      const result = await port.suggest(connection, {
        candidates: candidates.map(({ sheet, header, initialize, blankRoster }, candidate) => ({
          candidate, headerRow: header.row,
          mode: initialize ? 'model-vierge' : blankRoster ? 'en-tetes-seuls' : 'eleves-presents',
          columns: [...header.columns].filter(([column]) => !header.names.includes(column)).slice(0, 100)
            .map(([column, label]) => ({ column, label: label.slice(0, 160) })),
          matches: planWorkbookWrites(book.sheets[sheet], header, notebook, {}).matched.length,
        })),
        targets: workbookTargets(candidates[0].header, notebook).map(({ label, max }, target) => ({
          target, label: max === null ? label.slice(0, 200) : `${label.slice(0, 200)} (sur ${max})`,
        })),
      }, job.signal);
      job.signal.throwIfAborted();
      setBusy('Vérification et création de la copie Excel…');
      await new Promise(resolve => setTimeout(resolve, 0));
      job.signal.throwIfAborted();
      const plan = automaticWorkbookPlan(book.sheets, candidates, notebook, result, updateExisting);
      const checked = book.check(plan.sheet, plan.writes);
      const safeWrites = new Set(checked.safe);
      const addedRows = new Set(plan.addedRows);
      const blockedRows = new Set(plan.writes.filter(write => addedRows.has(write.row) && !safeWrites.has(write)).map(write => write.row));
      const safe = checked.safe.filter(write => !blockedRows.has(write.row));
      const notes = safe.filter(write => 'points' in write);
      const added = plan.created - blockedRows.size;
      if (!notes.length) {
        if (checked.unchanged && !plan.unmatched.length && !blockedRows.size) {
          setStatus(checked.skipped
            ? 'Aucune modification : les notes comparées sont déjà à jour. Les cellules non modifiables ont été conservées.'
            : 'Aucune modification : les notes reconnues sont déjà à jour.');
          return;
        }
        throw new Error(plan.unmatched.length && !checked.skipped && !checked.unchanged
          ? 'Aucune note n’a pu être rattachée à une ligne unique. Vérifiez les noms ou identifiants des élèves.'
          : 'Aucune note à écrire dans les colonnes reconnues. Les cellules existantes non modifiables ont été conservées.');
      }
      const bytes = book.fill(plan.sheet, safe);
      const copies = new Set(notes.map(note => note.row)).size;
      const summary = updateExisting
        ? `${notes.length - checked.updated} note(s) ajoutée(s), ${checked.updated} note(s) mise(s) à jour${added ? ` et ${added} ligne(s) élève ajoutée(s)` : ''}.`
        : `${notes.length} note(s) renseignée(s) pour ${copies} copie(s)${added ? ` dont ${added} ligne(s) élève ajoutée(s)` : ''}.`;
      setReady({ bytes, filename: workbook.file.replace(/\.xlsx$/i, '') + (updateExisting ? '-mis-a-jour.xlsx' : '-rempli.xlsx'),
        revision: notebook.revision, summary,
        details: [
          ...(plan.recoveredFromAbstention ? ['LM Studio n’a pas proposé de tableau ; les en-têtes du modèle correspondent au barème.'] : []),
          ...(checked.skipped ? [`${checked.skipped} cellule(s) laissée(s) intacte(s) : valeur, formule ou zone fusionnée.`] : []),
          ...(blockedRows.size ? [`${blockedRows.size} ligne(s) élève non ajoutée(s) : cellules non modifiables.`] : []),
          ...(plan.unmatched.length ? [`${plan.unmatched.length} copie(s) sans ligne unique dans le classeur.`] : []),
          ...(plan.mapped < notebook.questions.length ? ['Certaines questions n’ont pas de colonne reconnue.'] : []),
        ],
      });
    } catch (error) {
      if (!job.signal.aborted) setIssue(error instanceof Error ? error.message : 'Impossible de remplir ce classeur. Réessayez.');
    } finally {
      if (task.current === job) stop();
    }
  }

  function download(bytes: Uint8Array, filename: string) {
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }

  return <section ref={panel} tabIndex={-1} className={expanded ? 'voice-notebook-panel workbook-open' : 'workbook-closed'} aria-labelledby={title} aria-busy={Boolean(busy)}>
    <h3 id={title} className={expanded ? undefined : 'visually-hidden'}>Classeur de notes</h3>
    {!expanded ? <Button variant="outline" onClick={() => setExpanded(true)}>Exporter vers Excel</Button> : <>
      {pendingCopies > 0 && <StatusNotice tone="warning">
        Export partiel · {pendingCopies} {pendingCopies === 1 ? 'copie reste' : 'copies restent'} à traiter.
        Seules les notes actuelles du carnet seront exportées.
        {onCopies && <Button variant="outline" disabled={Boolean(busy)} onClick={onCopies}>Voir le suivi des copies</Button>}
      </StatusNotice>}
      {port.create && <div className="ds-action-group">
        <Button disabled={Boolean(busy) || !notebook.copies.length} onClick={() => {
          if (!port.create) return;
          try {
            download(port.create(notebook), 'notes.xlsx');
            setIssue('');
            setStatus('Nouveau classeur généré sur cet appareil.');
          } catch {
            setIssue('Impossible de créer le classeur. Réessayez.');
          }
        }}>Télécharger un nouveau classeur</Button>
        <small>Les notes manquantes et les totaux incomplets restent vides.</small>
      </div>}
      <p>Choisissez votre fichier .xlsx. LM Studio repère les colonnes du barème et Companion prépare une copie sans toucher à l’original.</p>
      <Checkbox checked={updateExisting} disabled={Boolean(busy)} onChange={event => {
        setUpdateExisting(event.currentTarget.checked); setReady(undefined); setIssue('');
        setStatus(source ? 'Relancez le remplissage pour appliquer ce mode au classeur chargé.' : '');
      }}>Mettre à jour les notes déjà présentes dans la copie</Checkbox>
      <Field label="Classeur Excel" htmlFor={title + '-file'}>
        <TextInput id={title + '-file'} type="file" accept=".xlsx" disabled={Boolean(busy)} onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void run(file);
        }} />
      </Field>
      {source && <p>{source.file}</p>}
      {busy && <div className="ds-action-group"><StatusNotice tone="info">{busy} {elapsed > 0 && <span aria-hidden="true">{elapsed} s</span>}</StatusNotice>
        <Button variant="secondary" onClick={() => { stop(); setStatus('Opération annulée.'); }}>Arrêter</Button></div>}
      {issue && <StatusNotice tone="error">{issue}</StatusNotice>}
      {status && <StatusNotice tone="info">{status}</StatusNotice>}
      {stale && <StatusNotice tone="warning">Les notes ont changé. Relancez le remplissage pour obtenir la dernière version.</StatusNotice>}
      {ready && !stale && <>
        <StatusNotice tone="success">{ready.summary}</StatusNotice>
        {ready.details.map(detail => <p key={detail}>{detail}</p>)}
        <Button onClick={() => download(ready.bytes, ready.filename)}>Télécharger la copie remplie</Button>
      </>}
      <div className="ds-action-group">
        {source && !busy && (issue || status || stale) && <Button variant="secondary" onClick={() => { void run(); }}>Relancer le remplissage</Button>}
        <Button variant="quiet" disabled={Boolean(busy)} onClick={() => {
          setExpanded(false); setSource(undefined); setReady(undefined); setIssue(''); setStatus(''); setUpdateExisting(false);
        }}>Fermer l’export Excel</Button>
      </div>
    </>}
  </section>;
}
