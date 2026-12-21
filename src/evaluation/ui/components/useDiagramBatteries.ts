import { downloadJson as downloadScientificDiagramJson } from '../../../shared/ui/downloadJson.ts';
import { useEffect, useRef, useState } from 'react';
import { radarPlanDescription, RADAR_TEST_PROTOCOL_NAMES, type RadarTestStep } from '../../domain/diagramLabRadarLaunch.ts';
import { describeRadarBattery } from '../../domain/radarBatteryExecution.ts';
import { blindGraphProfileIssue, type BlindGraphPromptVariant } from '../../domain/scientificDiagramBlindGraph.ts';
import type { ImageInput } from '../../../shared/domain/imageInput.ts';
import { SCIENTIFIC_DIAGRAM_BASE_CASE_IDS, SCIENTIFIC_DIAGRAM_POINTER_CASE_IDS, type ScientificDiagramFixtureId } from '../../domain/scientificDiagramFixtures.ts';
import {
  DIAGRAM_SENSITIVITY_CASE_IDS,
  diagramSensitivityContext,
  type DiagramSensitivityCaseId,
  type DiagramSensitivityPromptMode,
} from '../../domain/scientificDiagramSensitivity.ts';
import { diagramMethodIssue, type DiagramMethodSelection, type DiagramProtocolCount } from '../../domain/scientificDiagramProtocol.ts';

import { prepareBundledDiagramFile, prepareSensitivityImage } from './diagramFixtureImages.ts';
import type { ScientificDiagramProtocolPanelProps } from './diagramProtocolTypes.ts';

export function useDiagramBatteries({
  selectedProfiles, busy: externalBusy, onPrepareImages, onRunFixtures, onStop,
  fixtureReport, sensitivityReport, blindGraphReport,
  onClearFixtureReport, onClearSensitivityReport, onClearBlindGraphReport,
  onRunSensitivity, onRunBlindGraph, autoRequest, onAutoRequestConsumed,
  onAutoBusyChange, onAutoStepChange, onAutoEvaluationFinished, onAutoWasStopped,
}: ScientificDiagramProtocolPanelProps) {
  const [logprobBusy, setLogprobBusy] = useState(false);
  const logprobController = useRef<AbortController | null>(null);
  const busy = externalBusy || logprobBusy;
  const [uploading, setUploading] = useState(false);
  const [fixtureCount, setFixtureCount] = useState<DiagramProtocolCount>(1);
  const [fixtureLoading, setFixtureLoading] = useState(false);
  const [fixtureMessage, setFixtureMessage] = useState('');
  const [sensitivityLoading, setSensitivityLoading] = useState(false);
  const [blindGraphLoading, setBlindGraphLoading] = useState(false);
  const [blindGraphMessage, setBlindGraphMessage] = useState('');
  const [blindGraphPromptVariant, setBlindGraphPromptVariant] = useState<BlindGraphPromptVariant>('pixel-arrows');
  const [sensitivityMessage, setSensitivityMessage] = useState('');
  const [sensitivityPromptSelection, setSensitivityPromptSelection] = useState<'standard' | 'guided' | 'compare'>('standard');
  const [methodSelection, setMethodSelection] = useState<DiagramMethodSelection>('compare');
  const [activeProtocol, setActiveProtocol] = useState<'reference' | 'arrows' | 'classroom' | 'semantic' | 'graph'>('reference');
  const autoClaimed = useRef<number | null>(null);
  const autoStopRequested = useRef(false);
  function stopProtocol() {
    if (logprobController.current) { logprobController.current.abort(); return; }
    autoStopRequested.current = true;
    onStop();
  }
  const [radarAutoStatus, setRadarAutoStatus] = useState('');
  const [diagnosticCopyMessage, setDiagnosticCopyMessage] = useState('');
  const [autoSequenceRunning, setAutoSequenceRunning] = useState(false);
  const [activeAutoStep, setActiveAutoStep] = useState<RadarTestStep | null>(null);
  const profileIssues = selectedProfiles.map((profile) => diagramMethodIssue(profile, methodSelection)).filter((issue): issue is string => Boolean(issue));
  const canRunFixtures = !busy && !uploading && !fixtureLoading && !sensitivityLoading && !blindGraphLoading && selectedProfiles.length > 0 && profileIssues.length === 0;
  const blindGraphIssue = selectedProfiles.length === 0
    ? 'Sélectionnez au moins une configuration dans « Configurations à exécuter » plus haut.'
    : selectedProfiles.map(blindGraphProfileIssue).find((issue): issue is string => Boolean(issue)) ?? null;
  const canRunBlindGraph = !busy && !uploading && !fixtureLoading && !sensitivityLoading && !blindGraphLoading &&
    !blindGraphIssue;

  async function runBlindObservation(zoomUncertainArrows = false, override?: RadarTestStep): Promise<boolean> {
    if (!override && !canRunBlindGraph) return false;
    setBlindGraphLoading(true);
    onClearBlindGraphReport();
    setBlindGraphMessage('Préparation des six schémas…');
    try {
      const cases: Array<{ id: DiagramSensitivityCaseId; images: ImageInput[] }> = [];
      for (const id of DIAGRAM_SENSITIVITY_CASE_IDS) {
        const prepared = await onPrepareImages([await prepareSensitivityImage(id)]);
        if (!prepared.length) throw new Error('Préparation impossible pour ' + id);
        cases.push({ id, images: prepared });
      }
      const result = await onRunBlindGraph({ cases, repetitions: override?.repetitions ?? fixtureCount,
        zoomUncertainArrows, promptVariant: override?.graphVariant ?? blindGraphPromptVariant });
      setBlindGraphMessage(result.cases.reduce((sum, item) => sum + item.experiments.length, 0) +
        ' observation(s) effectuée(s). Vérifiez les inconnues avant de comparer les méthodes.');
      return result.cases.every((item) =>
        item.experiments.length >= (override?.repetitions ?? fixtureCount)
        && item.experiments.length % (override?.repetitions ?? fixtureCount) === 0
        && item.experiments.every((run) => run.status === 'success'));
    } catch (cause) {
      setBlindGraphMessage('Observation interrompue : ' +
        (cause instanceof Error ? cause.message : String(cause)));
      return false;
    } finally {
      setBlindGraphLoading(false);
    }
  }

  async function runSensitivity(override?: RadarTestStep): Promise<boolean> {
    if (!override && !canRunFixtures) return false;
    setSensitivityLoading(true);
    onClearSensitivityReport();
    setSensitivityMessage('Préparation des six variantes…');
    try {
      const images = new Map<DiagramSensitivityCaseId, ImageInput[]>();
      for (const id of DIAGRAM_SENSITIVITY_CASE_IDS) {
        const prepared = await onPrepareImages([await prepareSensitivityImage(id)]);
        if (!prepared.length) throw new Error('Préparation impossible pour ' + id);
        images.set(id, prepared);
      }
      const requestedMode = override?.promptMode ?? sensitivityPromptSelection;
      const promptModes: DiagramSensitivityPromptMode[] = requestedMode === 'compare'
        ? ['standard', 'guided'] : [requestedMode];
      const cases = promptModes.flatMap((promptMode) =>
        DIAGRAM_SENSITIVITY_CASE_IDS.map((id) => ({
          id, promptMode, context: diagramSensitivityContext(promptMode), images: images.get(id)!,
        })));
      setSensitivityMessage('');
      const completed = await onRunSensitivity({ cases, promptModes,
        repetitions: override?.repetitions ?? fixtureCount, methodSelection: override?.method ?? methodSelection });
      const count = completed.cases.reduce((sum, item) => sum + item.experiments.length, 0);
      setSensitivityMessage(count + ' essai(s) terminés. Vérifiez les écarts, les abstentions et les faux positifs.');
      return completed.cases.every((item) => item.experiments.length >=
        (override?.repetitions ?? fixtureCount) &&
        item.experiments.length % (override?.repetitions ?? fixtureCount) === 0 &&
        item.experiments.every((run) => run.status === 'success'));
    } catch (cause) {
      setSensitivityMessage('Série interrompue : ' + (cause instanceof Error ? cause.message : String(cause)));
      return false;
    } finally {
      setSensitivityLoading(false);
    }
  }

  async function runPreparedFixtures(ids: readonly ScientificDiagramFixtureId[],
    override?: Pick<RadarTestStep, 'method' | 'repetitions' | 'resume'>): Promise<boolean> {
    if (!override && !canRunFixtures) return false;
    setFixtureLoading(true);
    onClearFixtureReport();
    setFixtureMessage('Chargement des schémas intégrés…');
    try {
      const cases: Array<{ id: ScientificDiagramFixtureId; images: ImageInput[] }> = [];
      for (const id of ids) {
        // Vite bundles and precaches the images with the application. Nothing
        // is fetched from a third-party image service or sent to a cloud here.
        const file = await prepareBundledDiagramFile(id);
        const prepared = await onPrepareImages([file]);
        if (!prepared.length) throw new Error('Le schéma ' + id + ' n’a pas pu être préparé.');
        cases.push({ id, images: prepared });
      }
      setFixtureMessage('');
      const result = await onRunFixtures({ cases, repetitions: override?.repetitions ?? fixtureCount,
        methodSelection: override?.method ?? methodSelection, ...(override?.resume ? { resume: override.resume } : {}) });
      const completed = result.cases.reduce((sum, item) => sum + item.experiments.length, 0);
      setFixtureMessage(completed + ' passage(s) terminés. Comparez les notes et les verdicts, puis exportez le rapport.');
      return ids.every((id) => {
        const experiments = result.cases.find((item) => item.caseId === id)?.experiments ?? [];
        return experiments.length >= (override?.repetitions ?? fixtureCount) &&
          experiments.length % (override?.repetitions ?? fixtureCount) === 0 &&
          experiments.every((run) => run.status === 'success');
      });
    } catch (cause) {
      setFixtureMessage('Protocole interrompu : ' + (cause instanceof Error ? cause.message : String(cause)));
      return false;
    } finally {
      setFixtureLoading(false);
    }
  }

  // A radar action is consumed exactly once. It uses the same bundled images,
  // preparers and runners as the manual test buttons. Wait until the requested
  // saved profile has been selected by the parent before calling any endpoint.
  useEffect(() => {
    if (!autoRequest || autoClaimed.current === autoRequest.id || busy ||
      fixtureLoading || sensitivityLoading || blindGraphLoading || uploading) return;
    if (selectedProfiles.length !== 1 || selectedProfiles[0]?.id !== autoRequest.profileId) return;

    autoClaimed.current = autoRequest.id;
    autoStopRequested.current = false;
    onAutoRequestConsumed?.(autoRequest.id);
    const profile = selectedProfiles[0]!;
    const issue = autoRequest.steps.map((step) =>
      step.protocol === 'semantic' || step.protocol === 'graph' ? 'Le test historique S0–S5 sur les flèches dirigées est retiré du radar des dessins d’observation.' : diagramMethodIssue(profile, step.method))
      .find((reason): reason is string => Boolean(reason));
    if (issue) {
      setDiagnosticCopyMessage('');
      setRadarAutoStatus('Lancement impossible pour ' + profile.name + '. Cause : ' + issue);
      // Release the queue even when a saved profile cannot execute a strategy.
      // Otherwise a batch of methods can hang forever before its first API call.
      void Promise.resolve(onAutoEvaluationFinished?.(autoRequest,
        autoRequest.steps.map(step => ({protocol: step.protocol, complete: false}))))
        .catch(() => undefined)
        .finally(() => onAutoBusyChange?.(false));
      return;
    }
    setDiagnosticCopyMessage('');
    setRadarAutoStatus('Lancement depuis le radar : ' + radarPlanDescription(autoRequest.steps) + '.');
    setAutoSequenceRunning(true);
    onAutoBusyChange?.(true);
    void (async () => {
      const stepResults: Array<{ protocol: RadarTestStep['protocol']; complete: boolean }> = [];
      try {
      for (const [index, step] of autoRequest.steps.entries()) {
        const description = describeRadarBattery(autoRequest, index);
        onAutoStepChange?.(autoRequest, index);
        setActiveProtocol(step.protocol);
        setActiveAutoStep(step);
        setFixtureCount(step.repetitions);
        setMethodSelection(step.method);
        setSensitivityPromptSelection(step.promptMode);
        setBlindGraphPromptVariant(step.graphVariant);
        setRadarAutoStatus('Stratégie choisie : ' + description.selectedMethod +
          ' · Batterie ' + description.batteryIndex + '/' + description.batteryTotal +
          ' : ' + description.batteryLabel + ' · Moteur utilisé : ' + description.engineLabel +
          ' · ' + profile.name + '.');
        const resumeIds = step.resume ? [...new Set(step.resume.slots.map(slot => slot.caseId as ScientificDiagramFixtureId))] : null;
        const ok = step.protocol === 'reference'
          ? await runPreparedFixtures(resumeIds ?? SCIENTIFIC_DIAGRAM_BASE_CASE_IDS, step)
          : step.protocol === 'arrows'
            ? await runPreparedFixtures(resumeIds ?? SCIENTIFIC_DIAGRAM_POINTER_CASE_IDS, step)
            : step.protocol === 'semantic'
              ? await runSensitivity(step)
              : await runBlindObservation(step.zoom, step);
        stepResults.push({ protocol: step.protocol, complete: ok });
        if (autoStopRequested.current || onAutoWasStopped?.()) {
          setRadarAutoStatus('Campagne interrompue après ' + (index + 1) +
            '/' + autoRequest.steps.length + ' batteries. Les résultats déjà enregistrés restent consultables.');
          return;
        }
        // Each battery is independent. An unusable A/B/C run must not prevent
        // a still-needed D/E, semantic or graph measurement from being tried.
      }
      const failed = stepResults.filter((step) => !step.complete).map((step) => RADAR_TEST_PROTOCOL_NAMES[step.protocol]);
      const result = onAutoEvaluationFinished
        ? await onAutoEvaluationFinished(autoRequest, stepResults)
        : failed.length ? 'Campagne partielle pour ' + profile.name + ' : batteries incomplètes : ' +
          failed.join(', ') + '. Consultez les campagnes pour les détails.'
          : 'Batteries terminées pour ' + profile.name + '. Consultez le radar pour vérifier les mesures.';
      setRadarAutoStatus(result);
      } catch (cause) {
        setRadarAutoStatus('Vérification du radar impossible pour ' + profile.name + ' : ' +
          (cause instanceof Error ? cause.message : String(cause)) + '. Consultez les campagnes enregistrées.');
      } finally {
        setAutoSequenceRunning(false);
        setActiveAutoStep(null);
        onAutoBusyChange?.(false);
      }
    })();
    // Intentional once-per-request orchestration: each caller is bound to the
    // user-selected profile and the request ID is claimed synchronously.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRequest, busy, fixtureLoading, sensitivityLoading, blindGraphLoading, uploading, selectedProfiles]);

  function downloadBlindGraphReport() {
    if (blindGraphReport) downloadScientificDiagramJson(blindGraphReport, 'companion-graphe-visuel.json');
  }

  function downloadSensitivityReport() {
    if (sensitivityReport) downloadScientificDiagramJson(sensitivityReport, 'companion-sensibilite-semantique.json');
  }

  function downloadFixtureReport() {
    if (fixtureReport) downloadScientificDiagramJson(fixtureReport, 'companion-schemas-scientifiques.json');
  }

  async function copyFixtureReport() {
    if (!fixtureReport) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(fixtureReport, null, 2));
      setFixtureMessage('Rapport des dessins scientifiques copié : collez-le dans notre conversation.');
    } catch {
      setFixtureMessage('Copie bloquée : utilisez « Exporter le rapport JSON ».');
    }
  }

  return {
    busy, uploading, setUploading, logprobController, setLogprobBusy, profileIssues, stopProtocol,
    fixtureCount, setFixtureCount, fixtureLoading, fixtureMessage, sensitivityLoading, blindGraphLoading,
    methodSelection, setMethodSelection, activeProtocol, setActiveProtocol, canRunFixtures,
    radarAutoStatus, diagnosticCopyMessage, setDiagnosticCopyMessage, autoSequenceRunning, activeAutoStep,
    runPreparedFixtures, copyFixtureReport, downloadFixtureReport,
    sensitivityPromptSelection, setSensitivityPromptSelection, runSensitivity, sensitivityReport,
    downloadSensitivityReport, sensitivityMessage, blindGraphPromptVariant, setBlindGraphPromptVariant,
    canRunBlindGraph, runBlindObservation, blindGraphReport, downloadBlindGraphReport,
    blindGraphIssue, blindGraphMessage,
  };
}
