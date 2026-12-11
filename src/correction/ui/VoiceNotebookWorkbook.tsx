import { useEffect, useId, useRef, useState } from 'react';
import { Button, DesignSystemSelect, Field, StatusNotice, TextInput } from '../../shared/ui/design-system/index.ts';
import type { VoiceNotebookConnection } from '../ports/voiceNotebook.ts';
import type { Notebook } from '../domain/voiceNotebook.ts';
import { fitsWorkbookScale, mergeWorkbookSuggestions, planWorkbookWrites, workbookHeaders, workbookTargets, type WorkbookHeader } from '../domain/voiceNotebookWorkbook.ts';
import type { VoiceNotebookWorkbookPort, VoiceWorkbook } from '../ports/voiceNotebookWorkbook.ts';
type Choice = { sheet: number; header: WorkbookHeader };
const badFile = 'Classeur illisible ou non pris en charge. Choisissez un fichier .xlsx non protégé (5 Mo maximum).';

export function VoiceNotebookWorkbook({ notebook, connection, port }: { notebook: Notebook; connection?: VoiceNotebookConnection; port: VoiceNotebookWorkbookPort }) {
  const title = useId();
  const task = useRef<AbortController | null>(null);
  useEffect(() => () => task.current?.abort(), []);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState('');
  const [state, setState] = useState<{ file: string; book: VoiceWorkbook; choices: Choice[] }>();
  const [choice, setChoice] = useState(-1);
  const [mapping, setMapping] = useState<Record<string, number>>({});
  const [issue, setIssue] = useState('');
  const [done, setDone] = useState('');
  const [pendingSuggestions, setPendingSuggestions] = useState<Record<string, number> | null>(null);
  const [showColumns, setShowColumns] = useState(false);
  const pick = state?.choices[choice];
  const sheet = pick && state?.book.sheets[pick.sheet];
  const targets = pick ? workbookTargets(pick.header, notebook) : [];
  const duplicates = new Set(Object.values(mapping)).size !== Object.keys(mapping).length;
  const plan = sheet && pick && !duplicates ? planWorkbookWrites(sheet, pick.header, notebook, mapping) : undefined;

  function select(index: number, choices: Choice[]) {
    setChoice(index);
    const header = choices[index]?.header;
    const suggestions = header ? workbookTargets(header, notebook) : [];
    setMapping(Object.fromEntries(suggestions.flatMap(target => target.suggested === null ? [] : [[target.key, target.suggested]])));
    setDone('');
    setIssue('');
    setPendingSuggestions(null);
  }

  function cancel() {
    task.current?.abort();
    task.current = null;
    setBusy('');
  }

  async function load(file: File) {
    if (task.current) return;
    setState(undefined);
    setDone('');
    setIssue('');
    if (!/\.xlsx$/i.test(file.name) || file.size > 5 * 1024 * 1024) { setIssue(badFile); return; }
    const job = new AbortController();
    task.current = job;
    setBusy('Lecture du classeur…');
    try {
      const bytes = await file.arrayBuffer();
      if (job.signal.aborted) return;
      const book = await port.open(new Uint8Array(bytes), job.signal);
      if (job.signal.aborted) return;
      const choices = book.sheets.flatMap((sheet, index) => workbookHeaders(sheet).map(header => ({ sheet: index, header })));
      const withMatches = choices.map(({ sheet, header }, index) => ({
        index, count: planWorkbookWrites(book.sheets[sheet], header, notebook, {}).matched.length,
      })).filter(choice => choice.count > 0);
      select(withMatches.length === 1 ? withMatches[0].index : choices.length === 1 ? 0 : -1, choices);
      setState({ file: file.name, book, choices });
      if (!choices.length) setIssue('Aucune colonne « Élève », « Copie » ou « Nom » n’a été reconnue dans les 40 premières lignes.');
    } catch {
      if (!job.signal.aborted) setIssue(badFile);
    } finally {
      if (!job.signal.aborted) cancel();
    }
  }

  const [preview, setPreview] = useState<{ state: typeof state; choice: number; mapping: object; revision: number; count: number; skipped: number }>();
  const currentPreview = preview && preview.state === state && preview.choice === choice &&
    preview.mapping === mapping && preview.revision === notebook.revision ? preview : undefined;
  async function prepare(download: boolean) {
    if (task.current || !state || !pick || !sheet || !plan?.writes.length) return;
    const job = new AbortController();
    task.current = job;
    setIssue('');
    setDone('');
    setBusy(download ? 'Création de la copie Excel…' : 'Vérification des cellules…');
    try {
      await new Promise(resolve => setTimeout(resolve, 0));
      if (job.signal.aborted) return;
      const { safe, skipped } = state.book.check(pick.sheet, plan.writes);
      setPreview({ state, choice, mapping, revision: notebook.revision, count: safe.length, skipped });
      if (!download || !safe.length) return;
      const bytes = state.book.fill(pick.sheet, safe);
      const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = state.file.replace(/\.xlsx$/i, '') + '-rempli.xlsx';
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      setDone(`Copie Excel créée : ${safe.length} cellule(s) renseignée(s).`);
    } catch {
      if (!job.signal.aborted) setIssue('Impossible de préparer cette copie. Le classeur d’origine n’a pas été modifié.');
    } finally {
      if (!job.signal.aborted) cancel();
    }
  }

  async function suggest() {
    if (!pick || !connection || task.current || duplicates) return;
    const job = new AbortController();
    task.current = job;
    setIssue('');
    setDone('');
    setPendingSuggestions(null);
    setBusy('Analyse des en-têtes par LM Studio…');
    try {
      const available = [...pick.header.columns].filter(([column]) =>
        !pick.header.names.includes(column) && !Object.values(mapping).includes(column)).slice(0, 100);
      const response = await port.suggest(connection, {
        columns: available.map(([column, label]) => ({ column, label: label.slice(0, 160) })),
        targets: targets.map(({ key, label, max }, target) => ({ key, label: `${label} (sur ${max})`, target }))
          .filter(({ key }) => !Object.hasOwn(mapping, key))
          .map(({ label, target }) => ({ label: label.slice(0, 240), target })),
      }, job.signal);
      if (job.signal.aborted) return;
      const merged = mergeWorkbookSuggestions({ ...pick.header, columns: new Map(available) }, targets, mapping, response);
      if (Object.keys(merged).length === Object.keys(mapping).length) setDone('Aucune colonne supplémentaire proposée.');
      else setPendingSuggestions(merged);
    } catch {
      if (!job.signal.aborted) setIssue('Pas de suggestion utilisable de LM Studio. Vous pouvez choisir les colonnes vous-même.');
    } finally {
      if (!job.signal.aborted) cancel();
    }
  }

  return <section className="voice-notebook-panel" aria-labelledby={title}>
    <h3 id={title}>Classeur de notes</h3>
    {!expanded ? <Button variant="outline" onClick={() => setExpanded(true)}>Remplir mon classeur Excel</Button> : <>
      <p>Choisissez votre fichier .xlsx. Companion remplit une copie et ne remplace ni les valeurs existantes ni les formules.</p>
      <Field label="Classeur Excel" htmlFor={title + "-file"}>
        <TextInput id={title + "-file"} type="file" accept=".xlsx" disabled={Boolean(busy)} onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void load(file);
        }} />
      </Field>
      {busy && <div><StatusNotice tone="info">{busy}</StatusNotice><Button variant="secondary" onClick={() => { cancel(); setDone('Opération annulée.'); }}>Arrêter</Button></div>}
      {issue && <StatusNotice tone="error">{issue}</StatusNotice>}
      {done && <StatusNotice tone="success">{done}</StatusNotice>}
      {state && state.choices.length > 0 && <>
        <p>{state.file}</p>
        <Field label="Feuille et ligne d’en-tête" htmlFor={title + "-sheet"}>
          <DesignSystemSelect id={title + "-sheet"} value={choice} disabled={Boolean(busy)} onChange={e => select(Number(e.currentTarget.value), state.choices)}>
            <option value={-1}>Choisir la feuille</option>
            {state.choices.map(({ sheet, header }, index) =>
              <option key={index} value={index}>{state.book.sheets[sheet].name} · ligne {header.row}</option>)}
          </DesignSystemSelect>
        </Field>
      </>}
      {plan && <p>{plan.matched.length} copie(s) retrouvée(s) ; {plan.unmatched.length} sans correspondance unique.</p>}
      {plan && (plan.matched.length > 0 || plan.unmatched.length > 0) && <details>
        <summary>Vérifier le rapprochement des copies</summary>
        <ul>{plan.matched.map(({ label, row }) => <li key={row}>{label} → ligne {row}</li>)}
          {plan.unmatched.map(label => <li key={label}>{label} : non exportée</li>)}</ul>
      </details>}
      {pick && <details open={showColumns} onToggle={event => setShowColumns(event.currentTarget.open)}>
        <summary>Vérifier ou modifier les colonnes</summary>
        <div className="voice-notebook-input-grid">
          {targets.map(target => <Field key={target.key} label={target.label} htmlFor={title + target.key}>
            <DesignSystemSelect id={title + target.key} value={mapping[target.key] ?? ''} disabled={Boolean(busy)} onChange={event => {
              const value = Number(event.currentTarget.value);
              const next = { ...mapping };
              if (value) next[target.key] = value;
              else delete next[target.key];
              setMapping(next);
              setPendingSuggestions(null);
              setDone('');
            }}>
              <option value="">Ne pas remplir</option>
              {[...pick.header.columns].filter(([column, label]) => !pick.header.names.includes(column) && fitsWorkbookScale(label, target.max)).map(([column, label]) =>
                <option key={column} value={column}>{label} · colonne {column}</option>)}
            </DesignSystemSelect>
          </Field>)}
        </div>
        {connection && !duplicates && targets.some(target => !Object.hasOwn(mapping, target.key)) &&
          [...pick.header.columns.keys()].some(column => !pick.header.names.includes(column) && !Object.values(mapping).includes(column)) &&
          <div className="ds-action-group">
            <Button disabled={Boolean(busy)} variant="outline" onClick={() => { void suggest(); }}>Suggérer des colonnes avec LM Studio</Button>
            <p>Envoie uniquement les en-têtes de colonnes et le barème à votre serveur configuré, pas les lignes des élèves ni leurs notes.</p>
          </div>}
        {pendingSuggestions && <div>
          <p>Colonnes proposées, à vérifier :</p>
          <ul>{targets.filter(target => !Object.hasOwn(mapping, target.key) && Object.hasOwn(pendingSuggestions, target.key))
            .map(target => <li key={target.key}>{target.label} → {pick.header.columns.get(pendingSuggestions[target.key])}</li>)}</ul>
          <Button variant="secondary" disabled={Boolean(busy)} onClick={() => {
            setMapping(pendingSuggestions); setPendingSuggestions(null);
          }}>Retenir les colonnes proposées</Button>
        </div>}
      </details>}
      {duplicates && <StatusNotice tone="error">Une même colonne ne peut pas recevoir deux résultats.</StatusNotice>}
      {pick && !duplicates && !plan?.writes.length && <p>Aucune note à exporter. Vérifiez les noms des copies et les colonnes.</p>}
      {currentPreview && <StatusNotice tone="info">
        {currentPreview.count} {currentPreview.count === 1 ? 'cellule à remplir' : 'cellules à remplir'}. {currentPreview.skipped > 0 && `${currentPreview.skipped} ${currentPreview.skipped === 1 ? "cellule laissée intacte" : "cellules laissées intactes"} (valeur, formule ou zone fusionnée).`}
      </StatusNotice>}
      {pick && <div className="voice-notebook-section-heading">
        {!currentPreview ? <Button disabled={Boolean(busy) || !plan?.writes.length} onClick={() => { void prepare(false); }}>Prévisualiser le remplissage</Button> :
          <Button disabled={Boolean(busy) || !currentPreview.count} onClick={() => { void prepare(true); }}>Télécharger la copie remplie</Button>}
      </div>}
      <Button variant="quiet" disabled={Boolean(busy)} onClick={() => {
        setExpanded(false); setState(undefined); setPreview(undefined); setIssue(''); setDone('');
      }}>Fermer le remplissage Excel</Button>
    </>}
  </section>;
}
