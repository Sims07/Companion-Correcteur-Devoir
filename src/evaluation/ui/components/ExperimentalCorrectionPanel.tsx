import { useEffect, useRef, useState } from 'react';
import { type CorrectionWorkspaceService, type Rubric, type ScientificDiagramAnalysisService } from '../../../correction/api/index.ts';
import { downloadJson } from '../../../shared/ui/downloadJson.ts';
import type { AiModelConfiguration } from '../../../shared/domain/aiModelProfiles.ts';
import type { ImageInput } from '../../../shared/domain/imageInput.ts';
import {
  runExperimentalCorrection, type ExperimentalCampaign, type ExperimentalCopy,
} from '../../application/experimentalCorrection.ts';
import {
  rankCampaigns, validationCategories, validationTargets,
  type ValidationCategory,
} from '../../domain/experimentalValidation.ts';
import type { ExperimentalLabRepository } from '../../ports/experimentalLabRepository.ts';
import { pairedGradeErrors } from '../../domain/referenceComparison.ts';
import './ExperimentalCorrectionPanel.css';

const percent = (value: number) => new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 1 }).format(value);
const seconds = (value: number) => (value / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' s';

interface Props {
  view?: 'experimental';
  repository: ExperimentalLabRepository;
  service: CorrectionWorkspaceService;
  classifier: ScientificDiagramAnalysisService;
  configuration: AiModelConfiguration;
  onConfigure: () => void;
  onInspect?: () => void;
  otherRunActive: boolean;
  teacherImages: ImageInput[];
}

export function ExperimentalCorrectionPanel({ view, repository, service, classifier, configuration, onConfigure, onInspect, otherRunActive, teacherImages }: Props) {
  const [category, setCategory] = useState<ValidationCategory>('biology');
  const [question, setQuestion] = useState('');
  const [rubric, setRubric] = useState<Rubric>();
  const [subjectImages, setSubjectImages] = useState<ImageInput[]>([]);
  const [copies, setCopies] = useState<ExperimentalCopy[]>([]);
  const [compareReferences, setCompareReferences] = useState(false);
  const [repetitions, setRepetitions] = useState(1);
  const [classroomCorpus, setClassroomCorpus] = useState(false);
  const [runtime, setRuntime] = useState('');
  const [quantization, setQuantization] = useState('');
  const [campaigns, setCampaigns] = useState<ExperimentalCampaign[]>([]);
  const [current, setCurrent] = useState<ExperimentalCampaign>();
  const [comparison, setComparison] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState('');
  const [progress, setProgress] = useState<{ current: number; total: number; phase: string; calls: number }>();
  const [elapsed, setElapsed] = useState(0);
  const operation = useRef(false);
  const run = useRef<AbortController | null>(null);
  const startedAt = useRef(0);

  useEffect(() => {
    if (!view) return;
    let active = true;
    repository.campaigns().then(history => {
      if (!active) return;
      setCampaigns(previous => [...new Map([...history, ...previous].map(item => [item.id, item])).values()]);
    }).catch(() => { if (active) setError('Impossible de lire l’historique expérimental.'); });
    return () => { active = false; };
  }, [repository, view]);

  const running = Boolean(progress);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setElapsed(performance.now() - startedAt.current), 250);
    return () => window.clearInterval(timer);
  }, [running]);

  useEffect(() => () => run.current?.abort(), []);

  const targets = rubric ? validationTargets(rubric) : [];
  const comparable = campaigns.find(item => item.id === comparison);
  const ranking = comparable ? rankCampaigns(campaigns.filter(item => item.corpusId === comparable.corpusId)) : [];

  async function perform(label: string, operationBody: () => Promise<void>) {
    if (operation.current) return;
    operation.current = true;
    setError('');
    setNotice('');
    setPending(label);
    try { await operationBody(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'L’opération a échoué.'); }
    finally { operation.current = false; setPending(''); }
  }

  async function execute() {
    if (!rubric || otherRunActive) return;
    await perform('Correction expérimentale en cours', async () => {
      const controller = new AbortController();
      run.current = controller;
      startedAt.current = performance.now();
      setElapsed(0);
      setProgress({ current: 0, total: copies.length * repetitions * (compareReferences ? 2 : 1), phase: 'Préparation du corpus', calls: 0 });
      try {
        const campaign = await runExperimentalCorrection({
          category, question, rubric, copies, subjectImages, configuration,
          repetitions, classroomCorpus, runtime, quantization, compareReferences,
        }, service, classifier, controller.signal, setProgress);
        run.current = null;
        setProgress(undefined);
        setPending('Enregistrement de la campagne');
        setCurrent(campaign);
        await repository.saveCampaign(campaign);
        setCampaigns(previous => [campaign, ...previous]);
        setComparison(campaign.id);
        setNotice('Campagne terminée et enregistrée.');
      } catch (cause) {
        if (controller.signal.aborted) setNotice('Expérience interrompue. Le corpus est disponible pour un nouvel essai.');
        else throw cause;
      } finally { run.current = null; setProgress(undefined); }
    });
  }

  async function importRubric(file: File) {
    await perform('Import du barème', async () => {
      const imported = await service.importRubric(file);
      setRubric(imported.rubric);
      setClassroomCorpus(false);
      setCopies(previous => previous.map(copy => ({ ...copy, reference: [], grade: undefined })));
      setNotice(imported.warnings.length ? imported.warnings.join(' ') : 'Barème importé.');
    });
  }

  async function importImages(files: File[], subject: boolean) {
    await perform(subject ? 'Import du sujet' : 'Import de la copie', async () => {
      const images = await service.prepareFiles(files);
      if (!images.length) throw new Error('Aucune page exploitable.');
      setClassroomCorpus(false);
      if (subject) setSubjectImages(images);
      else setCopies(previous => [...previous, { id: crypto.randomUUID(), images, reference: [] }]);
      setNotice(subject ? 'Sujet importé.' : 'Copie de test ajoutée.');
    });
  }

  return <section hidden={!view} className="panel experimental-correction" aria-labelledby="experimental-correction-title">
    <h3 id="experimental-correction-title">Correction expérimentale</h3>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {pending && !progress && <p role="status">{pending}…</p>}
    {progress && <div className="evaluation-progress" role="status"><p>{progress.phase} · Essai {progress.current}/{progress.total}
      {' · '}{progress.calls} appels observés · {seconds(elapsed)}</p></div>}
    {progress && <button type="button" className="secondary-button" disabled={!run.current || run.current.signal.aborted} onClick={() => {
      run.current?.abort();
      setProgress(previous => previous && { ...previous, phase: 'Interruption en cours' });
    }}>Arrêter l’expérience</button>}
    {view === 'experimental' && <>
      <fieldset disabled={Boolean(pending)} className="experimental-fields">
        <legend>Corpus et configuration</legend>
        <label>Catégorie<select value={category} onChange={event => setCategory(event.target.value as ValidationCategory)}>
          {Object.entries(validationCategories).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select></label>
        <label>Sujet ou consigne<textarea value={question} onChange={event => setQuestion(event.target.value)} /></label>
        <label>Importer le sujet (facultatif)<input type="file" accept="image/*,.pdf" multiple onChange={event => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = '';
          if (files.length) void importImages(files, true);
        }} /></label>
        {subjectImages.length > 0 && <button type="button" className="text-button" onClick={() => setSubjectImages([])}>Retirer les {subjectImages.length} page(s) du sujet</button>}
        <label>Importer le barème<input type="file" accept=".json,.csv,.xlsx,.txt" onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void importRubric(file);
        }} /></label>
        {rubric && <p>{rubric.title} · {targets.length} unité(s) d’évaluation</p>}
        <label>Ajouter une copie de test (toutes ses pages)<input type="file" accept="image/*,.pdf" multiple onChange={event => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = '';
          if (files.length) void importImages(files, false);
        }} /></label>
        {teacherImages.length > 0 && <button type="button" className="secondary-button" onClick={() => {
          setCopies(previous => [...previous, { id: crypto.randomUUID(), images: teacherImages.map(page => ({ ...page })), reference: [] }]);
          setClassroomCorpus(false);
          setNotice('Copie de Correction ajoutée à cet essai.');
        }}>Ajouter la copie ouverte dans Correction à cet essai</button>}
        <label><input type="checkbox" checked={compareReferences} onChange={event => setCompareReferences(event.target.checked)} />
          Comparer avec et sans copies corrigées</label>
        {compareReferences && <p>Importez les versions anonymisées sans notes visibles et saisissez les notes séparément.
          Chaque copie sera évaluée deux fois avec les mêmes réglages. Seules les transcriptions et les notes des autres copies serviront d’exemples.</p>}
        {copies.map((copy, index) => <details key={copy.id}>
          <summary>Copie de test {index + 1} · {copy.images.length} page(s) · Notes de référence</summary>
          {compareReferences && <label>Note globale de la copie {index + 1} (facultative si le détail est complet)
            <input type="number" step="any" min="0" value={copy.grade ?? ''} onChange={event => {
              const grade = event.target.value === '' ? undefined : Number(event.target.value);
              setCopies(previous => previous.map(item => item.id === copy.id ? { ...item, grade } : item));
            }} /></label>}
          <div className="experimental-references">
            {targets.map((target, targetIndex) => <label key={targetIndex}>
              {target.label} / {target.max}
              <input aria-label={`Copie ${index + 1} · ${target.label}`} type="number" step="any"
                min={Math.min(0, target.max)} max={Math.max(0, target.max)} value={copy.reference[targetIndex] ?? ''}
                onChange={event => {
                  const value = event.target.value === '' ? null : Number(event.target.value);
                  setClassroomCorpus(false);
                  setCopies(previous => previous.map(item => item.id === copy.id ? {
                    ...item, reference: targets.map((_, unit) => unit === targetIndex ? value : item.reference[unit] ?? null),
                  } : item));
                }} />
            </label>)}
          </div>
          <button type="button" className="text-button" onClick={() => setCopies(previous => previous.filter(item => item.id !== copy.id))}>Retirer la copie {index + 1}</button>
        </details>)}
        <label>Répétitions par copie<select value={repetitions} onChange={event => setRepetitions(Number(event.target.value))}>
          {[1, 2, 3].map(count => <option key={count}>{count}</option>)}
        </select></label>
        <div className="experimental-references">
          <label>Moteur d’inférence et version<input value={runtime} onChange={event => setRuntime(event.target.value)} /></label>
          <label>Quantification du modèle<input value={quantization} onChange={event => setQuantization(event.target.value)} /></label>
        </div>
        <label><input type="checkbox" checked={classroomCorpus} onChange={event => setClassroomCorpus(event.target.checked)} /> Copies de classe distinctes et anonymisées, notes de référence vérifiées</label>
        <p>Les pages importées sont envoyées à la connexion de la configuration experte sélectionnée.</p>
        <p>Modèle d’analyse · {configuration.analysisModel || 'À configurer'}</p>
        <button type="button" className="secondary-button" onClick={onConfigure}>Modifier les réglages de l’essai</button>
        <button type="button" className="primary-button" disabled={otherRunActive || !rubric || !copies.length || (!question.trim() && !subjectImages.length) || !configuration.analysisModel} onClick={() => { void execute(); }}>Lancer la correction expérimentale</button>
      </fieldset>
      {current && <CampaignResult campaign={current} />}
      {onInspect && <button type="button" className="secondary-button" onClick={onInspect}>Voir les appels dans l’inspecteur réseau</button>}
    </>}
    {view && <>
      <h4>Historique des corrections expérimentales</h4>
      <label>Comparer sur le même corpus<select value={comparison} onChange={event => setComparison(event.target.value)}>
        <option value="">Toutes les campagnes</option>
        {campaigns.map(item => <option key={item.id} value={item.id}>{new Date(item.createdAt).toLocaleString('fr-FR')} · {item.savedDiagramProfile ? item.savedDiagramProfile.name + ' · Batterie Radar' : item.applied.analysisModel}</option>)}
      </select></label>
      {(comparable ? ranking : [...campaigns].sort((a, b) => b.createdAt.localeCompare(a.createdAt))).map(item => <details key={item.id} className="experimental-record">
        <summary>{validationCategories[item.category]} · {item.applied.analysisModel} · {new Date(item.createdAt).toLocaleString('fr-FR')}</summary>
        <CampaignResult campaign={item} />
      </details>)}
    </>}
  </section>;
}

function CampaignResult({ campaign }: { campaign: ExperimentalCampaign }) {
  const metrics = campaign.assessment?.metrics;
  const paired = campaign.referenceGrades && pairedGradeErrors(campaign.trials, campaign.referenceGrades);
  const copies = [...new Set(campaign.trials.map(trial => trial.copy))];
  return <div className="experimental-result">
    <p>{campaign.profile.strategy} · {campaign.applied.transport} · {campaign.runtime || 'Moteur non renseigné'} · {campaign.quantization || 'Quantification non renseignée'}</p>
    {paired && <section><h4>Comparaison avec les notes du professeur</h4>
      <p>{paired.pairs}/{paired.attempted} paires complètes · {paired.improved} améliorées · {paired.worse} dégradées · {paired.pairs - paired.improved - paired.worse} inchangées.</p>
      {paired.pairs > 0 && <p>Écart absolu moyen en points sur les mêmes essais · sans exemples {paired.baseline?.toFixed(2)} · avec exemples {paired.examples?.toFixed(2)}.</p>}
    </section>}
    {metrics && <dl className="experimental-metrics">
      <div><dt>Exactitude</dt><dd>{percent(metrics.exactness)}</dd></div>
      <div><dt>Écart absolu moyen</dt><dd>{percent(metrics.meanError)}</dd></div>
      <div><dt>Complétude</dt><dd>{percent(metrics.completeness)}</dd></div>
      <div><dt>Appels en erreur ou essais échoués</dt><dd>{percent(metrics.errorRate)} des essais</dd></div>
      <div><dt>Interventions</dt><dd>{percent(metrics.interventionRate)}</dd></div>
      <div><dt>Variation maximale</dt><dd>{percent(metrics.instability)}</dd></div>
      <div><dt>Durée moyenne</dt><dd>{seconds(metrics.meanDurationMs)}</dd></div>
    </dl>}
    {campaign.issues.length ? <ul>{campaign.issues.map(issue => <li key={issue}>{issue}</li>)}</ul> : <p>Seuils de validation atteints.</p>}
    {campaign.trials.map(trial => <details key={JSON.stringify([trial.copy, trial.repetition, trial.arm])}>
      <summary>Copie {copies.indexOf(trial.copy) + 1} · Essai {trial.repetition}{trial.arm && (trial.arm === 'baseline' ? ' · Sans exemples' : ' · Avec exemples')}{campaign.referenceGrades && ' · Note du professeur '+campaign.referenceGrades[trial.copy]} · {seconds(trial.elapsedMs)} · {trial.calls} appels</summary>
      {trial.errorMessage && <p>{trial.errorMessage}</p>}
      {trial.proposal && <>
        <p>{trial.proposal.summary} · {trial.proposal.finalScore} points{trial.proposal.scoreIncomplete ? ' · Note partielle' : ''}</p>
        <ul>{trial.proposal.criteria.map(item => <li key={item.criterionId}>{item.rationale || item.evidence}</li>)}</ul>
      </>}
      {trial.peakWorkers > 0 && <p>Parallélisme observé · {trial.peakWorkers} au maximum</p>}
      {trial.responses.length > 0 && <p>Tours Responses · {trial.responses.length} · {trial.responses.reduce((sum, round) => sum + (round.cachedPromptTokens ?? 0), 0)} jetons déclarés en cache</p>}
      <ul>{trial.scores.map((value, index) => <li key={index}>{campaign.targets[index].label} · {value ?? 'Non évalué'}
        {campaign.references[trial.copy] && ' · Référence ' + campaign.references[trial.copy][index]}</li>)}</ul>
    </details>)}
    <button type="button" className="secondary-button" onClick={() => downloadJson(campaign, 'companion-experiment-' + campaign.id + '.json')}>Exporter les résultats et diagnostics</button>
  </div>;
}
