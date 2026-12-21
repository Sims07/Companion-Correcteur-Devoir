import { VisualLogprobPilotPanel } from './VisualLogprobPilotPanel.tsx';
import { ControlledVisualTrial } from './ControlledVisualTrial.tsx';
import { downloadJson as downloadScientificDiagramJson } from '../../../shared/ui/downloadJson.ts';
import { ZoomableImage } from '../../../shared/ui/components/ZoomableImage.tsx';
import { useMemo, useState } from 'react';
import { radarBatteryEngine } from '../../domain/radarBatteryExecution.ts';
import type { Rubric } from '../../../correction/api/index.ts';
import type { ImageInput } from '../../../shared/domain/imageInput.ts';
import { getRubricSubcriteria, validateRubric } from '../../../correction/api/index.ts';
import { Button, TextArea } from '../../../shared/ui/design-system/index.ts';
import { DesignSystemSelect } from '../../../shared/ui/components/DesignSystemSelect.tsx';
import { FilePicker } from '../../../shared/ui/components/FilePicker.tsx';
import { useScientificDiagramDraft } from '../../../shared/ui/useScientificDiagramDraft.ts';
import { SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC, SCIENTIFIC_DIAGRAM_FIXTURES, SCIENTIFIC_DIAGRAM_BASE_CASE_IDS, SCIENTIFIC_DIAGRAM_POINTER_CASE_IDS, SCIENTIFIC_DIAGRAM_CLASSROOM_CASE_IDS } from '../../domain/scientificDiagramFixtures.ts';
import {
  diagramMethodIssue,
  diagramMethodLabels,
  selectDiagramMethods,
  diagramTargetKey,
  type DiagramMethodSelection,
  type DiagramGold,
  type DiagramProtocolCount,
} from '../../domain/scientificDiagramProtocol.ts';
import { SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC, parseScientificDiagramRubric } from '../../../correction/api/index.ts';
import './PilotEvaluationPanel.css';
import './ScientificDiagramProtocolPanel.css';
import { fixtureImageUrls, prepareBundledDiagramFile } from './diagramFixtureImages.ts';
import { DiagramFixtureResults } from './DiagramFixtureResults.tsx';
import { HistoricalDiagramProtocols } from './HistoricalDiagramProtocols.tsx';
import { useDiagramBatteries } from './useDiagramBatteries.ts';
import type { ScientificDiagramProtocolPanelProps } from './diagramProtocolTypes.ts';

export function ScientificDiagramProtocolPanel(props: ScientificDiagramProtocolPanelProps) {
  const { selectedProfiles, progress, onPrepareImages, onRun, onManageProfiles, report, fixtureReport,
    onClearReport, onClearFixtureReport, onOpenRadar, onLogprobRunChange } = props;
  const batteries = useDiagramBatteries(props);
  const {
    busy, uploading, setUploading, logprobController, setLogprobBusy, profileIssues, stopProtocol,
    fixtureCount, setFixtureCount, fixtureLoading, fixtureMessage, sensitivityLoading, blindGraphLoading,
    methodSelection, setMethodSelection, activeProtocol, setActiveProtocol, canRunFixtures,
    radarAutoStatus, diagnosticCopyMessage, setDiagnosticCopyMessage, autoSequenceRunning, activeAutoStep,
    runPreparedFixtures, copyFixtureReport, downloadFixtureReport,
  } = batteries;
  const [rubric, setRubric] = useState<Rubric>(() => structuredClone(SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC));
  const [context, setContext] = useState('');
  const [images, setImages] = useState<ImageInput[]>([]);
  const [repetitions, setRepetitions] = useState<DiagramProtocolCount>(1);
  const [gold, setGold] = useState<DiagramGold>({});
  const [message, setMessage] = useState('');
  // Persist only the teacher-provided personal exercise. Bundled synthetic
  // fixtures and historical test results have separate storage.
  const personalSnapshot = useMemo(() => ({
    images, rubric, context, gold, repetitions, methodSelection,
  }), [images, rubric, context, gold, repetitions, methodSelection]);
  const personalDraft = useScientificDiagramDraft('personal-lab', personalSnapshot, saved => {
    setImages(saved.images);
    setRubric(saved.rubric);
    setContext(saved.context ?? '');
    setGold(saved.gold ?? {});
    setRepetitions(saved.repetitions ?? 1);
    setMethodSelection(saved.methodSelection === 'vision-then-analysis'
      ? 'compare' : saved.methodSelection ?? 'compare');
    if (saved.images.length) setMessage('Schéma personnel retrouvé sur cet appareil. Vous pouvez relancer l’analyse.');
  });
  const targets = rubric.criteria.flatMap((criterion) =>
    getRubricSubcriteria(criterion).map((item) => ({ criterion, item, key: diagramTargetKey(criterion.id, item.id) })));
  const validation = validateRubric(rubric);
  const canRun = personalDraft.canUseDraft && !busy && !uploading && !fixtureLoading && !sensitivityLoading && !blindGraphLoading && images.length > 0 && validation.valid && selectedProfiles.length > 0 && profileIssues.length === 0;
  async function importRubric(files: FileList | null) {
    if (!files?.length || busy || uploading) return;
    try {
      const imported = parseScientificDiagramRubric(JSON.parse(await files[0]!.text()) as unknown);
      setRubric(imported);
      setGold({});
      onClearReport();
      setMessage('Barème importé : ' + imported.criteria.length + ' critères. Les critères de compréhension sans sous-critères ont été exclus.');
    } catch (cause) {
      setMessage('Import refusé : ' + (cause instanceof Error ? cause.message : String(cause)));
    }
  }

  async function importImages(files: FileList | null) {
    if (!files?.length || busy || uploading) return;
    setUploading(true);
    // An import failure must not wipe an earlier teacher copy.
    try {
      const prepared = await onPrepareImages(Array.from(files));
      if (!prepared.length) throw new Error('Aucune page exploitable.');
      setImages(prepared);
      onClearReport();
      setMessage(prepared.length + ' page(s) préparée(s). Vous pouvez lancer une analyse unique ou choisir plusieurs passages.');
    } catch (cause) {
      setMessage('Lecture impossible : ' + (cause instanceof Error ? cause.message : String(cause)));
    } finally { setUploading(false); }
  }

  async function start() {
    if (!canRun) return;
    onClearReport();
    setMessage('');
    try {
      const completed = await onRun({
        rubric: structuredClone(rubric), context: context.trim(),
        images, gold: { ...gold }, repetitions, methodSelection,
      });
      setMessage(completed.experiments.length ? 'Mesures disponibles : le rapport ne contient aucune photographie.' : 'Aucun essai terminé.');
    } catch (cause) {
      setMessage('Erreur du protocole : ' + (cause instanceof Error ? cause.message : String(cause)));
    }
  }

  function exportReport() {
    if (report) downloadScientificDiagramJson(report, 'companion-protocole-schema-scientifique.json');
  }

  async function copyReport() {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
      setMessage('Rapport copié : vous pouvez le coller dans la conversation pour l’analyse.');
    } catch {
      setMessage('Copie bloquée par le navigateur : utilisez « Exporter JSON ».');
    }
  }

  return <section className="pilot-evaluation-panel diagram-protocol-panel" aria-label="Protocole schémas scientifiques">
    <h3 className="evaluation-visually-hidden">Schémas scientifiques · batteries de tests</h3>
    {radarAutoStatus && <div className="diagram-radar-return-note" role="status" aria-live="polite" aria-label="Suivi du lancement depuis le radar">
      <span>{radarAutoStatus}</span>
      {radarAutoStatus.startsWith('Lancement impossible') && <Button variant="secondary" onClick={() => {
        void navigator.clipboard.writeText(radarAutoStatus)
          .then(() => setDiagnosticCopyMessage('Erreur copiée.'))
          .catch(() => setDiagnosticCopyMessage('Copie impossible : sélectionnez le message ci-dessus.'));
      }}>Copier l’erreur</Button>}
      {radarAutoStatus.startsWith('Lancement impossible') && diagnosticCopyMessage && <small>{diagnosticCopyMessage}</small>}
      {!autoSequenceRunning && onOpenRadar && <Button variant="secondary" disabled={busy || fixtureLoading || sensitivityLoading || blindGraphLoading} onClick={onOpenRadar}>Revenir au radar</Button>}
    </div>}
    <div className="diagram-lab-catalog" role="tablist" aria-label="Protocoles automatiques des schémas scientifiques">
      {([
        ['reference', 'FORME', 'Qualité graphique', 'A/B/C · Présentation et justesse', '3 dessins'],
        ['arrows', 'LÉGENDES', 'Traits de rappel', 'D/E · Destinations des traits', '2 dessins'],
        ['classroom', 'OBSERVATION', 'Cas de classe synthétiques', 'R1/R2/R3 · Erreurs de copies', '3 dessins'],
      ] as const).map(([id, number, title, subtitle, count]) =>
        <button key={id} role="tab" type="button" aria-selected={activeProtocol === id}
          disabled={busy || uploading || fixtureLoading || sensitivityLoading || blindGraphLoading}
          onClick={() => setActiveProtocol(id)}>
          <strong>{title}</strong><small>{number} · {count}</small><span className="diagram-lab-catalog-description">{subtitle}</span>
        </button>)}
    </div>

    <p className="pilot-evaluation-hint">Dessins d’observation : aucun sens ni pointe de flèche exigé. Les anciens essais S0–S5 restent consultables dans les campagnes enregistrées.</p>
    <p className="diagram-lab-protocol-summary" role="status">{({ reference: '3 schémas · présentation, légendes et justesse', arrows: '2 schémas · traits corrects D et cibles incorrectes E', classroom: '3 dessins entièrement synthétiques · références provisoires, aucune copie privée', semantic: '6 variantes · erreurs biologiques et faux rejets', graph: '6 schémas · relations sans barème' } as const)[activeProtocol]}</p>
    {activeProtocol !== 'graph' && (autoSequenceRunning && activeAutoStep
      ? <div className="diagram-fixture-run-controls diagram-lab-method diagram-lab-auto-engine" role="status"
        aria-label="Moteur de la batterie automatique">
        <strong>Moteur réellement exécuté pour cette batterie</strong>
        <span>{radarBatteryEngine(activeAutoStep)}</span>
        <p className="pilot-evaluation-hint">Ce moteur est fixé par la campagne automatique, pas par le menu de test manuel.
          Une stratégie de graphe comme « détecteur des petites pointes (#439) » s'applique à la batterie Graphe des relations,
          et non à la qualité graphique A/B/C.</p>
      </div>
      : <div className="diagram-fixture-run-controls diagram-lab-method">
      <label htmlFor="diagram-method-selection">Méthode de correction scientifique à tester (essai manuel)</label>
      <DesignSystemSelect id="diagram-method-selection" value={methodSelection} disabled={busy || fixtureLoading || uploading}
        onChange={(event) => {
          setMethodSelection(event.currentTarget.value as DiagramMethodSelection);
          onClearReport();
          onClearFixtureReport();
        }}>
        <option value="compare">Comparer toutes les méthodes compatibles (recommandé)</option>
        <option value="graph-first-v1">{diagramMethodLabels['graph-first-v1']}</option>
        <option value="graph-first-v2">{diagramMethodLabels['graph-first-v2']}</option>
        <option value="direct-image-generative">Image → modèle génératif — sans OCR, raisonnement du profil</option>
        <option value="parallel-no-zoom">{diagramMethodLabels['parallel-no-zoom']}</option>
        <option value="parallel-historical-zoom">{diagramMethodLabels['parallel-historical-zoom']}</option>
        <option value="parallel-adaptive-zoom">{diagramMethodLabels['parallel-adaptive-zoom']}</option>
        <option value="direct-image-batch">{diagramMethodLabels['direct-image-batch']}</option>
        <option value="direct-image-generative-thinking">Image → modèle génératif — Think ON (serveur local)</option>
        <option value="compare-thinking">Comparer génératif direct : Think OFF / ON (modèle compatible)</option>
        <option value="direct-image-systemone">Image → décisionnel System One — sans OCR</option>
              <option value="direct-image-logprobs">Image → logprobs seuls · expérimental</option>
              <option value="direct-image-hybrid">Image → hybride logprobs + génératif · expérimental</option>
              <option value="direct-image-decision-hybrid-zoom">Image → hybride décisionnel + génératif + zoom</option>
              <option value="direct-image-hybrid-zoom">Image → hybride logprobs + génératif + zoom · expérimental</option>
      </DesignSystemSelect>
      <details className="diagram-lab-explanation"><summary>Compatibilité et limites des méthodes</summary><p className="pilot-evaluation-hint">Les méthodes sont choisies dans ce laboratoire uniquement. Les essais ordinaires respectent le raisonnement du profil (désactivé, faible, moyen ou élevé). Seule la comparaison explicite OFF / ON impose les deux modes. L’option OFF / ON nécessite un modèle Vision local qui accepte le paramètre de raisonnement. Le test utilise le niveau du profil. 4 096 tokens maximum par appel Think et 1 passage par défaut. Pensez à « Arrêter » si l’essai est trop long. Le rapport distingue Thinking demandé et trace réellement émise, sans enregistrer le raisonnement. Les modèles génératifs multimodaux reçoivent directement les images. Les modèles décisionnels compatibles image utilisent System One direct. Vision puis analyse est conservée uniquement dans les anciens rapports, pas dans les nouveaux tests.</p></details>
    </div>)}
    {(activeProtocol === 'reference' || activeProtocol === 'arrows' || activeProtocol === 'classroom') && <section id="evaluation-diagram-fixture-launch" className="diagram-protocol-fixtures" aria-label="Schémas de référence intégrés">
      <div className="diagram-protocol-fixtures-heading">
        <div>
          <h4>{activeProtocol === 'arrows' ? 'Traits de rappel : témoin D et dessin E aux cibles incorrectes' : activeProtocol === 'classroom' ? 'Trois cas inspirés de corrections scolaires — dessins 100 % synthétiques' : 'Qualité graphique : trois niveaux de référence A/B/C'}</h4>
          <p>A/B/C : difficulté progressive. D/E : <strong>mêmes mots et mêmes structures</strong>, mais quatre traits de rappel arrivent à la mauvaise structure en E. Ce sont de simples traits sans pointes de flèche, comme sur un dessin d’observation. Barème sur 10 points et références provisoires à valider par un enseignant. La différence attendue ne sera jamais envoyée au modèle.</p>
        </div>
      </div>
      <details className="diagram-lab-rubric" aria-label="Barème utilisé pour les batteries scientifiques">
        <summary>Voir le barème utilisé (10 points · 19 sous-critères)</summary>
        <p>Ce barème est transmis aux modèles pour A/B/C, D/E et R1/R2/R3. Les 2 points de compréhension portent sur la mitose végétale. Les références restent provisoires et ne sont jamais envoyées aux modèles.</p>
        {SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC.criteria.map((criterion) => <section key={criterion.id} className="diagram-lab-rubric-group">
          <h5>{criterion.title} · {criterion.maxPoints} points</h5>
          {criterion.description && <p>{criterion.description}</p>}
          <ul>{getRubricSubcriteria(criterion).map((sub) => <li key={sub.id}>
            <div><strong>{sub.title}</strong><span>{sub.maxPoints.toFixed(2)} pt</span></div>
            <p>{sub.description || 'Critère évalué selon son intitulé.'}</p>
          </li>)}</ul>
        </section>)}
      </details>
      <div className="diagram-fixture-run-controls">
        <div className="pilot-evaluation-actions">
          <label htmlFor="diagram-fixture-repeat-count">Passages par schéma</label>
          <DesignSystemSelect id="diagram-fixture-repeat-count" value={fixtureCount} disabled={busy || fixtureLoading}
            onChange={(event) => setFixtureCount(event.currentTarget.value === '5' ? 5 : event.currentTarget.value === '3' ? 3 : 1)}>
            <option value={1}>1 passage rapide</option>
            <option value={3}>3 répétitions</option>
            <option value={5}>5 répétitions</option>
          </DesignSystemSelect>
          {activeProtocol === 'reference' && <Button disabled={!canRunFixtures} onClick={() => { void runPreparedFixtures(SCIENTIFIC_DIAGRAM_BASE_CASE_IDS); }}>
            Tester les 3 schémas en un clic
          </Button>}
          {activeProtocol === 'classroom' && <Button disabled={!canRunFixtures}
            onClick={() => { void runPreparedFixtures(SCIENTIFIC_DIAGRAM_CLASSROOM_CASE_IDS); }}>
            Tester les 3 cas de classe synthétiques
          </Button>}
          {activeProtocol === 'arrows' && <Button variant="secondary" disabled={!canRunFixtures}
            onClick={() => { void runPreparedFixtures(SCIENTIFIC_DIAGRAM_POINTER_CASE_IDS); }}>
            Tester les traits D/E en un clic
          </Button>}
          {activeProtocol === 'arrows' && <Button variant="secondary"
            disabled={busy || fixtureLoading || !selectedProfiles.length
              || selectedProfiles.some((profile) => !!diagramMethodIssue(profile, 'graph-first-v2'))}
            onClick={() => {
              setMethodSelection('graph-first-v2');
              void runPreparedFixtures(SCIENTIFIC_DIAGRAM_POINTER_CASE_IDS,
                {method:'graph-first-v2',repetitions:1});
            }}>Tester D/E avec graphe V2</Button>}
          {(busy || fixtureLoading) && <Button variant="secondary" onClick={stopProtocol} disabled={!busy}>Arrêter maintenant</Button>}
        </div>
        <details className="diagram-lab-explanation"><summary>Conditions de comparaison</summary><p className="pilot-evaluation-hint">Choisissez 1 à 3 configurations dans la sélection au-dessus. Pour une comparaison équitable, le même barème et les mêmes images sont utilisés à chaque passage, par méthode et par profil. Exécution séquentielle. Un seul passage ne mesure pas la répétabilité.</p></details>
        {profileIssues.map((issue) => <p className="pilot-evaluation-hint" role="status" key={'fixture-' + issue}>{issue}</p>)}
        {(fixtureMessage || (busy && progress)) && <p role="status" className="pilot-evaluation-message">{fixtureMessage || progress}</p>}
      </div>
      <div className="diagram-fixture-grid">
        {SCIENTIFIC_DIAGRAM_FIXTURES.filter((fixture) => activeProtocol === 'reference'
          ? fixture.id === 'A' || fixture.id === 'B' || fixture.id === 'C'
          : activeProtocol === 'classroom' ? SCIENTIFIC_DIAGRAM_CLASSROOM_CASE_IDS.some(id => fixture.id === id)
            : fixture.id === 'D' || fixture.id === 'E').map((fixture) => <article key={fixture.id} className="diagram-fixture-card">
          <ZoomableImage src={fixtureImageUrls[fixture.id]} alt={'Schéma de mitose végétale — ' + fixture.label} />
          <div className="diagram-fixture-card-body">
            <div className="diagram-fixture-card-title">
              <strong>{fixture.label}</strong>
              <span>{fixture.referenceScore}/10 attendu</span>
            </div>
            <p>{fixture.description}</p>
            {fixture.classroomScenario && <p className="pilot-evaluation-hint"><strong>Image 100 % synthétique · référence non validée.</strong>{' '}
              Ce résultat de référence concerne uniquement le nouveau dessin, pas une copie d’élève.
              Les critères attendus restent soumis à validation pédagogique.</p>}
            {fixture.classroomScenario && <details><summary>Erreurs à détecter dans ce cas synthétique</summary>
              <ul>{fixture.classroomScenario.expectedFindings.map((finding) => <li key={finding}>{finding}</li>)}</ul>
            </details>}
            {fixture.layoutObservation && <p>
              <strong>Alignement en colonne : {fixture.layoutObservation.points}/{fixture.layoutObservation.maximumPoints} pt.</strong>{' '}
              {fixture.layoutObservation.reason}
            </p>}
            {fixture.labelPointerChallenge && <details>
              <summary>Voir les correspondances à vérifier</summary>
              <p>{fixture.labelPointerChallenge.expected === 'incorrect' ? 'Traits mal reliés attendus :' : 'Témoin avec traits corrects :'}</p>
              <ul>{fixture.labelPointerChallenge.descriptions.map((description) => <li key={description}>{description}</li>)}</ul>
            </details>}
            {fixture.referenceReview && <details>
              <summary>Voir le détail de la référence provisoire</summary>
              <p>Revue visuelle du {fixture.referenceReview.reviewedOn} — à valider par un enseignant. Les points partiels restent des appréciations.</p>
              <ul>{SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC.criteria.flatMap(criterion => (criterion.subcriteria ?? []).filter(sub => Boolean(fixture.referenceReview?.notes[sub.id])).map(sub =>
                <li key={sub.id}><strong>{sub.title} : {fixture.referencePoints[criterion.id + '::' + sub.id]}/{sub.maxPoints}</strong> — {fixture.referenceReview?.notes[sub.id]}</li>
              ))}</ul>
            </details>}
            <Button variant="secondary" disabled={!canRunFixtures}
              onClick={() => { void runPreparedFixtures([fixture.id]); }}>
              Tester ce schéma
            </Button>
          </div>
        </article>)}
      </div>
      {fixtureReport && <DiagramFixtureResults fixtureReport={fixtureReport} busy={busy} fixtureLoading={fixtureLoading}
        copyFixtureReport={copyFixtureReport} downloadFixtureReport={downloadFixtureReport} />}
    </section>}
    <HistoricalDiagramProtocols batteries={batteries} selectedProfiles={selectedProfiles} progress={progress} />
    <details className="diagram-lab-legacy">
      <summary>Essai libre avec un schéma personnel (fonction avancée)</summary>
      <p>Importez un schéma réel et lancez une analyse unique. Le barème est personnalisable ; les références du professeur et les répétitions sont facultatives.</p>
    <div className="diagram-protocol-inputs">
      <div className="diagram-protocol-import">
        <h4>1. Schéma et barème</h4>
        <FilePicker id="diagram-protocol-photos" title="Schéma à analyser" description="Photo(s) ou PDF du même schéma ; pages conservées ensemble dans un seul essai" accept="image/png,image/jpeg,image/webp,application/pdf,.pdf" multiple disabled={busy || uploading} onFilesSelected={(files) => { void importImages(files); }} />
        <p className="pilot-evaluation-hint">{uploading ? 'Préparation…' : images.length ? images.length + ' page(s) prêtes' : 'Aucune image fournie.'}</p>
        {!personalDraft.ready && <p role="status" className="pilot-evaluation-hint">Recherche du schéma personnel sauvegardé…</p>}
        {personalDraft.ready && personalDraft.status === 'saving' && <p role="status" className="pilot-evaluation-hint">Sauvegarde locale du schéma en cours…</p>}
        {personalDraft.ready && personalDraft.status === 'saved' && images.length > 0 &&
          <p role="status" className="pilot-evaluation-hint">Schéma sauvegardé sur cet appareil · conservé après rafraîchissement ou erreur IA.</p>}
        {personalDraft.error && <div role="alert" className="pilot-evaluation-hint">
          {personalDraft.error}
          <Button variant="secondary" onClick={personalDraft.retry}>Réessayer la sauvegarde</Button>
        </div>}
        {images.length > 0 && <Button variant="secondary" disabled={busy || uploading}
          onClick={() => { setImages([]); setGold({}); onClearReport(); setMessage('Schéma personnel retiré du brouillon local.'); }}>
          Retirer le schéma local
        </Button>}
        {images.length > 0 && <div className="diagram-personal-previews" aria-label="Pages importées">
          {images.map((image, index) => <ZoomableImage key={index}
            src={'data:' + image.mimeType + ';base64,' + image.base64}
            alt={'Page ' + (index + 1) + (image.fileName ? ' — ' + image.fileName : '')} />)}
        </div>}
        <div className="diagram-personal-setup" role="group" aria-label="Modèle de barème pour le schéma personnel">
          <button type="button" className="secondary-button" disabled={busy || uploading}
            aria-pressed={rubric.title === SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC.title}
            onClick={() => { setRubric(structuredClone(SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC)); setGold({}); onClearReport(); }}>
            Dessin scientifique · 8 points
          </button>
          <button type="button" className="secondary-button" disabled={busy || uploading}
            aria-pressed={rubric.title === SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC.title}
            onClick={() => { setRubric(structuredClone(SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC)); setGold({}); onClearReport(); }}>
            Mitose végétale · 10 points
          </button>
        </div>
        <FilePicker id="diagram-protocol-rubric" title="Barème du professeur (JSON)" description="Ou importez un barème propre au sujet : les critères du professeur priment sur les modèles intégrés." accept=".json,application/json" disabled={busy || uploading} onFilesSelected={(files) => { void importRubric(files); }} />
        <p className="pilot-evaluation-hint">Barème actif : <strong>{rubric.title}</strong> — {validation.maximumPoints} points, {targets.length} attendu{targets.length > 1 ? 's' : ''}. {rubric.title === SCIENTIFIC_DIAGRAM_REFERENCE_RUBRIC.title
          ? 'Le modèle générique ne note pas la compréhension : ces attendus dépendent du sujet.'
          : rubric.title === SCIENTIFIC_DIAGRAM_FIXTURE_RUBRIC.title
            ? 'Les 2 points de compréhension de ce modèle concernent spécifiquement la mitose végétale.'
            : 'Les attendus sont ceux du barème importé par le professeur.'}</p>
        <label htmlFor="diagram-protocol-context">Contexte biologique du dessin (facultatif pour les seuls critères de présentation)</label>
        <TextArea id="diagram-protocol-context" rows={2} disabled={busy} value={context}
          onChange={(event) => { setContext(event.currentTarget.value); onClearReport(); }}
          placeholder="Ex. coupe longitudinale de racine ; structures attendues, espèce, préparation…" />
      </div>
      <div className="diagram-protocol-reference">
        <h4>2. Référence du professeur (facultatif)</h4>
        <p className="pilot-evaluation-hint">Sans référence, l’analyse fournit ses décisions et sa couverture, sans prétendre mesurer la justesse. La répétabilité nécessite plusieurs passages.</p>
        <details className="diagram-protocol-reference-details">
          <summary>Renseigner les observations attendues pour mesurer la justesse</summary>
          <div className="diagram-protocol-labels">
          {rubric.criteria.map((criterion) => <fieldset key={criterion.id}>
            <legend>{criterion.title} · {criterion.maxPoints} pts</legend>
            {getRubricSubcriteria(criterion).map((sub) => {
              const key = diagramTargetKey(criterion.id, sub.id);
              return <label key={key} className="diagram-protocol-label-row" htmlFor={'diagram-gold-' + key}>
                <span>{sub.title} <small>({sub.maxPoints} pt)</small></span>
                <DesignSystemSelect id={'diagram-gold-' + key} aria-label={'Référence : ' + sub.title} disabled={busy}
                  value={gold[key] ?? ''} onChange={(event) => {
                    const choice = event.currentTarget.value;
                    setGold((current) => {
                      const next = { ...current };
                      if (choice === 'present' || choice === 'absent' || choice === 'partial') next[key] = choice;
                      else delete next[key];
                      return next;
                    });
                    onClearReport();
                  }}>
                  <option value="">Non renseigné</option>
                  <option value="present">Présent</option>
                  <option value="absent">Absent</option>
                  <option value="partial">Partiel</option>
                </DesignSystemSelect>
              </label>;
            })}
          </fieldset>)}
          </div>
        </details>
      </div>
    </div>
    <div id="evaluation-diagram-personal-launch" className="diagram-protocol-run">
      <h4>3. Lancer l’analyse du schéma</h4>
      <p className="pilot-evaluation-hint">Un passage suffit pour une première correction. Choisissez 3 ou 5 passages uniquement si vous souhaitez ensuite étudier la répétabilité.</p>
      <p className="pilot-evaluation-hint">Configurations : {selectedProfiles.length ? selectedProfiles.map((profile) =>
        profile.name + ' (' + selectDiagramMethods(profile, methodSelection).map((method) => diagramMethodLabels[method]).join(' / ') + ')').join(' · ') :
        'Aucune configuration active pour cet essai.'}</p>
      {!selectedProfiles.length && <div className="diagram-personal-setup" role="status">
        <p>Choisissez un modèle IA enregistré pour pouvoir lancer l’analyse.</p>
        {onManageProfiles && <Button variant="secondary" onClick={onManageProfiles}>Choisir un modèle à tester</Button>}
      </div>}
      {!images.length && <p className="pilot-evaluation-hint">Importez d’abord le schéma à analyser (image ou PDF). La copie sera conservée localement pour pouvoir recommencer après une erreur.</p>}
      {!validation.valid && <p role="status" className="pilot-evaluation-hint">Le barème doit être valide pour lancer le test.</p>}
      {profileIssues.map((issue) => <p className="pilot-evaluation-hint" role="status" key={issue}>{issue}</p>)}
      <div className="pilot-evaluation-actions">
        <label htmlFor="diagram-protocol-repeat-count">Passages du schéma personnel</label>
        <DesignSystemSelect id="diagram-protocol-repeat-count" disabled={busy} value={repetitions}
          onChange={(event) => setRepetitions(event.currentTarget.value === '5' ? 5 : event.currentTarget.value === '3' ? 3 : 1)}>
          <option value={1}>1 passage — analyse simple</option>
          <option value={3}>3 passages — répétabilité</option>
          <option value={5}>5 passages — répétabilité</option>
        </DesignSystemSelect>
        <Button disabled={!canRun} onClick={() => { void start(); }}>Analyser mon schéma</Button>
        {busy && <Button variant="secondary" onClick={stopProtocol}>Arrêter maintenant</Button>}
      </div>
      {(progress || message) && <p role="status" className="pilot-evaluation-message">{message || progress}</p>}
    </div>
    {report && <div id="evaluation-diagram-personal-results" className="pilot-evaluation-report" aria-label="Résultats du protocole schéma">
      <div className="pilot-evaluation-report-head">
        <div><h4>Résultats du schéma</h4><p>{report.experiments.length} essai(s) exécuté(s), {report.imageCount} page(s) par essai. Le taux de justesse exige des références renseignées par le professeur.</p></div>
        <div className="pilot-evaluation-report-actions">
          <Button variant="secondary" onClick={() => { void copyReport(); }}>Copier le rapport</Button>
          <Button variant="secondary" onClick={exportReport}>Exporter JSON</Button>
        </div>
      </div>
      <div className="pilot-evaluation-table-scroll">
        <table className="pilot-evaluation-table">
          <thead><tr><th>Modèle</th><th>Parcours</th><th>Essais</th><th>Justesse</th><th>Couverture</th><th>Stables et évalués</th><th>Temps moyen</th></tr></thead>
          <tbody>{report.summaries.map((summary) => <tr key={summary.profileId + '-' + summary.method}>
            <th scope="row">{summary.profileName} · {summary.model}</th>
            <td>{diagramMethodLabels[summary.method]}</td>
            <td>{summary.runsCompleted}/{summary.plannedRepetitions}</td>
            <td>{summary.accuracyPercent === null ? 'Non mesurable' : summary.accuracyPercent + ' %'}{summary.labelledTargets ? ' (' + summary.labelledTargets + ' références)' : ''}</td>
            <td>{summary.coveragePercent === null ? '—' : summary.coveragePercent + ' %'}</td>
            <td>{summary.plannedRepetitions === 1 ? 'Non mesuré (1 passage)' : summary.stableResolvedTargets === null ? 'Série incomplète' : summary.stableResolvedTargets + '/' + summary.totalTargets}</td>
            <td>{summary.meanDurationMs === null ? '—' : (summary.meanDurationMs / 1000).toFixed(1) + ' s'}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p className="pilot-evaluation-hint">{report.limitations} Le rapport n’exporte ni images, ni réponses brutes, ni clés API, ni adresses de serveur.</p>
      <details className="pilot-evaluation-reference">
        <summary>Voir les décisions par sous-critère et par passage</summary>
        {report.summaries.map((summary) => <div key={summary.profileId + '-' + summary.method}>
          <strong>{summary.profileName} — {summary.model}</strong>
          <div className="diagram-protocol-decision-list">
            {summary.decisions.map((decision) => <div key={decision.key}>
              <code>{decision.key}</code> · attendu : {decision.reference ?? 'non renseigné'}
              {' · '}réponses : {decision.choices.join(', ')}
              {decision.stableAndResolved ? ' · stable' : ''}
            </div>)}
          </div>
        </div>)}
      </details>
    </div>}
    </details>
    <VisualLogprobPilotPanel profiles={selectedProfiles}
      busy={props.busy || fixtureLoading || sensitivityLoading || blindGraphLoading || uploading || autoSequenceRunning}
      prepareCase={async id => onPrepareImages([await prepareBundledDiagramFile(id)])}
      onRunChange={(controller, running) => {
        logprobController.current = running ? controller : null;
        setLogprobBusy(running);
        onLogprobRunChange?.(controller, running);
      }} />
    <ControlledVisualTrial profiles={selectedProfiles} busy={busy} />
  </section>;
}
