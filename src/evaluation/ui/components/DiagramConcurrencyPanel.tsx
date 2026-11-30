import { multimodalPrefixModes, type MultimodalPrefixMode } from '../../../shared/domain/multimodalPrefix.ts';
import { DesignSystemSelect } from '../../../shared/ui/components/DesignSystemSelect.tsx';
import { chooseCriterionLevel, concurrencyBenchmarkProfileKey, concurrencyProfileKey } from '../../../shared/domain/concurrencyCalibration.ts';
import { useEffect, useRef, useState } from 'react';
import { criterionLevels, type CriterionWorkerLevel } from '../../../shared/domain/criterionConcurrency.ts';
import type { AiModelProfile } from '../../../shared/domain/aiModelProfiles.ts';
import { downloadJson } from '../../../shared/ui/downloadJson.ts';
import type { GradingProvider, OllamaSettings } from '../../../correction/api/index.ts';
import type { ImageInput } from '../../../shared/domain/imageInput.ts';
import { SCIENTIFIC_DIAGRAM_FIXTURES } from '../../domain/scientificDiagramFixtures.ts';
import { measureDiagramConcurrency, orderedDiagnosticVariants, diagnosticVariants, diagramBenchmarkLevels, diagramBenchmarkPlan, type DiagramConcurrencySample } from '../../application/diagramConcurrencyBenchmark.ts';
import { prepareBundledDiagramFile } from './ScientificDiagramProtocolPanel.tsx';

const prefixModeLabels: Record<MultimodalPrefixMode, string> = {
  parallel: 'Parallèle immédiat',
  'first-useful': 'Première unité seule, puis parallèle',
  sequential: 'Séquentiel à préfixe stable',
};

interface Props {
  visible: boolean; busy: boolean; setRunning: (active: boolean) => void; profiles: AiModelProfile[];
  prepare: (files: File[]) => Promise<ImageInput[]>;
  provider: (settings: OllamaSettings) => GradingProvider;
}

export function DiagramConcurrencyPanel({ visible, busy, profiles, prepare, provider, setRunning }: Props) {
  const [selected, select] = useState('');
  const [prefixMode, setPrefixMode] = useState(false);
  const [diagnosticMode, setDiagnosticMode] = useState(false);
  const [repetitions, setRepetitions] = useState(3);
  const [engine, setEngine] = useState('');
  const [runMetadata, setRunMetadata] = useState({ engine: '', repetitions: 3 });
  const [limit, setLimit] = useState<CriterionWorkerLevel>(4);
  const [targeted, setTargeted] = useState(false);
  const [subcriterionMode, setSubcriterionMode] = useState(false);
  const plan = diagramBenchmarkPlan(limit, targeted);
  const [status, setStatus] = useState('');
  const [started, setStarted] = useState<number | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [samples, setSamples] = useState<DiagramConcurrencySample[]>([]);
  const [model, setModel] = useState('');
  const [profileKey, setProfileKey] = useState('');
  const [memory, setMemory] = useState<Record<number, string>>({});
  const controller = useRef<AbortController | null>(null);
  const eligible = profiles.filter(p => p.configuration.correctionMethod === 'generative' && !p.configuration.hybridVisualLogprobs && p.configuration.analysisModel);
  const profile = eligible.find(p => p.id === selected) ?? eligible[0];
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (started === null) return;
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [started]);

  async function run() {
    if (!profile || busy || controller.current) return;
    const task = new AbortController();
    controller.current = task;
    const config = profile.configuration;
    const groups = diagnosticMode ? 4 : plan.groups;
    const leafMode = !diagnosticMode && subcriterionMode;
    const settings = { ...config, multimodalPrefixMode: undefined, criterionConcurrency: undefined, thinking: config.analysisThinking, thinkingLevel: config.analysisThinking ? config.analysisReasoningEffort : undefined,
      diagnosticStrategy: 'single' as const, criterionByCriterion: true };
    setRunning(true); setStarted(Date.now()); setSeconds(0); setStatus('Préparation des images de référence…');
    setSamples([]); setMemory({}); setModel(config.analysisModel);
    setRunMetadata({ engine: engine.trim(), repetitions });
    const rows: DiagramConcurrencySample[] = [];
    try {
      setProfileKey(concurrencyBenchmarkProfileKey(config, groups) + (leafMode ? ':subcriterion' : ''));
      const cases = [];
      for (const fixture of SCIENTIFIC_DIAGRAM_FIXTURES.filter(f => ['A', 'B', 'C'].includes(f.id))) {
        task.signal.throwIfAborted();
        cases.push({ fixture, images: await prepare([await prepareBundledDiagramFile(fixture.id)]) });
      }
      if (prefixMode) {
        for (const [index, { fixture, images }] of cases.entries()) {
          const modes = [...multimodalPrefixModes.slice(index), ...multimodalPrefixModes.slice(0, index)];
          for (const mode of modes) {
            task.signal.throwIfAborted();
            const progress = (n: number) => setStatus('Cas ' + fixture.id + ' · ' + prefixModeLabels[mode] + ' · ' + n + '/19 unités traitées');
            progress(0);
            const row = await measureDiagramConcurrency(fixture, images, mode === 'sequential' ? 1 : limit,
              () => provider({ ...settings, multimodalPrefixMode: mode, smartZoom: false }),
              task.signal, progress, groups, undefined, true, mode);
            task.signal.throwIfAborted();
            rows.push(row); setSamples([...rows]);
          }
        }
        setStatus('Comparaison des préfixes terminée.');
        return;
      }
      if (diagnosticMode || plan.warmup) {
        setStatus('Préchauffage du modèle…');
        const warmup = await measureDiagramConcurrency(cases[0]!.fixture, cases[0]!.images, 1, () => provider(settings), task.signal, () => {}, groups, undefined, leafMode);
        if (warmup.errors.length) throw new Error(warmup.errors.join(' · '));
      }
      if (diagnosticMode) {
        for (let repetition = 1; repetition <= repetitions; repetition++) {
          for (const [caseIndex, { fixture, images }] of cases.entries()) {
            for (const variant of orderedDiagnosticVariants(repetition, caseIndex)) {
              task.signal.throwIfAborted();
              const progress = (n: number) => setStatus('Répétition ' + repetition + '/' + repetitions + ' · Cas ' + fixture.id + ' · ' + variant.id + ' · ' + n + '/4 groupes terminés');
              progress(0);
              const row = await measureDiagramConcurrency(fixture, images, variant.level, () => provider(settings), task.signal, progress, 4, { variant, repetition });
              task.signal.throwIfAborted();
              rows.push(row); setSamples([...rows]);
            }
          }
        }
        setStatus('Diagnostic terminé. Aucun réglage automatique modifié.');
        return;
      }
      for (const level of plan.levels) {
        for (const { fixture, images } of cases) {
          const progress = (n: number) => setStatus('Cas ' + fixture.id + ' · concurrence ' + level + ' · ' + n + '/' + (leafMode ? 19 : groups) + ' unités traitées');
          progress(0);
          const row = await measureDiagramConcurrency(fixture, images, level, () => provider(settings), task.signal, progress, groups, undefined, leafMode);
          task.signal.throwIfAborted();
          rows.push(row); setSamples([...rows]);
        }
      }
      if (!plan.calibrate || leafMode) {
        setStatus('Comparaison terminée. Aucun réglage automatique modifié.');
        return;
      }
      const calibrationRows = rows.flatMap(row => {
        const level = criterionLevels.find(value => value === row.level);
        return level === undefined ? [] : [{ ...row, level }];
      });
      const recommendation = chooseCriterionLevel(calibrationRows);
      try {
        localStorage.setItem(concurrencyProfileKey(config, groups), String(recommendation));
        setStatus('Comparaison terminée. Mode automatique pour ce profil · ' + recommendation + ' critère(s) simultané(s).');
      } catch { setStatus('Comparaison terminée. Enregistrement local du niveau automatique indisponible.'); }
    } catch (error) {
      setStatus(task.signal.aborted ? 'Comparaison arrêtée.' : 'Échec de la comparaison · ' + String(error));
    } finally { controller.current = null; setStarted(null); setRunning(false); }
  }
  if (!visible) return null;
  return <section className="panel" aria-label="Parallélisme des schémas">
    <h3>Comparer la concurrence sur les schémas</h3>
    <p>Cas A, B et C · 19 sous-critères par copie. {!diagnosticMode && subcriterionMode ? 'Le vrai moteur de correction traite chaque sous-critère indépendamment.' : !diagnosticMode && plan.groups > 4 ? 'Les 19 sous-critères sont répartis en ' + plan.groups + ' groupes identiques à tous les niveaux de cette campagne.' : 'Chaque niveau traite les quatre critères du barème de référence.'}</p>
    <label>Profil génératif <DesignSystemSelect value={profile?.id ?? ''} disabled={started !== null} onChange={e => select(e.target.value)}>
      {eligible.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</DesignSystemSelect></label>
    <label>Campagne <DesignSystemSelect value={prefixMode ? 'prefix' : diagnosticMode ? 'diagnostic' : targeted ? 'targeted' : 'calibration'} disabled={started !== null} onChange={e => { setPrefixMode(e.target.value === 'prefix'); if (e.target.value === 'prefix' && (limit === 1 || limit > 8)) setLimit(4); setDiagnosticMode(e.target.value === 'diagnostic'); setTargeted(e.target.value === 'targeted'); setSamples([]); setStatus(''); }}>
      <option value="calibration">Comparer les niveaux (calibration)</option>
      <option value="targeted">Tester un seul niveau</option>
      <option value="prefix">Comparer les préfixes multimodaux</option>
      <option value="diagnostic">Diagnostic qualité du parallélisme</option>
    </DesignSystemSelect></label>
    {!diagnosticMode && !prefixMode && <label>Granularité du benchmark <DesignSystemSelect value={subcriterionMode ? 'subcriterion' : 'groups'} disabled={started !== null} onChange={e => { setSubcriterionMode(e.target.value === 'subcriterion'); setSamples([]); setStatus(''); }}>
      <option value="groups">Groupes historiques (4, 8 ou 16)</option>
      <option value="subcriterion">Moteur de correction · 19 sous-critères</option>
    </DesignSystemSelect></label>}
    {!diagnosticMode && !prefixMode && <p>{subcriterionMode ? 'Chaque appel reçoit toutes les images, même à ×1. Les mesures ne remplacent pas les calibrations historiques.' : 'Le niveau 1 conserve la conversation séquentielle ; les niveaux parallèles renvoient les images à chaque groupe, sans contexte partagé. Les anciennes calibrations ne sont pas réutilisées.'} {targeted ? 'Test direct sans préchauffage ni calibration automatique.' : !plan.calibrate && !subcriterionMode ? 'Campagne expérimentale à 16 groupes, sans calibration automatique.' : ''}</p>}
    {prefixMode && <p>19 sous-critères par cas, sans zoom. La durée inclut la première unité utile. L’ordre des stratégies tourne entre les cas.</p>}
    {diagnosticMode ? <>
      <p>Diagnostic uniquement : mêmes images, barème et profil. Aucun changement du niveau automatique. Ordre des variantes alterné.</p>
      <p>{diagnosticVariants.map(v => v.id + ' : ' + v.label).join(' · ')}</p>
      <label>Répétitions par cas et variante <DesignSystemSelect value={repetitions} disabled={started !== null} onChange={e => setRepetitions(Number(e.target.value))}>
        <option value={1}>1 (exploratoire)</option><option value={3}>3</option><option value={5}>5</option>
      </DesignSystemSelect></label>
      <label>Moteur d’exécution (déclaration manuelle) <input value={engine} disabled={started !== null} onChange={e => setEngine(e.target.value)} placeholder="Ex. oMLX, version…" /></label>
    </> : <label>{targeted ? 'Niveau à tester' : 'Concurrence maximale'} <DesignSystemSelect value={limit} disabled={started !== null} onChange={e => setLimit(Number(e.target.value) as CriterionWorkerLevel)}>
      {(prefixMode ? criterionLevels.filter(n => n > 1) : diagramBenchmarkLevels).map(n => <option key={n}>{n}</option>)}</DesignSystemSelect></label>}
    <button className="primary-button" disabled={!profile || busy || started !== null} onClick={() => void run()}>{prefixMode ? 'Comparer les préfixes' : diagnosticMode ? 'Lancer le diagnostic qualité' : targeted ? 'Lancer le test ciblé' : 'Comparer les niveaux de concurrence'}</button>
    {started !== null && <button onClick={() => controller.current?.abort()}>Arrêter la comparaison</button>}
    <p role="status">{status} {started !== null && seconds + ' s'}</p>
    {!!samples.length && <><h4>{model}</h4><table><thead><tr>{[...(diagnosticMode ? ['Variante / répétition'] : prefixMode ? ['Stratégie'] : []), 'Cas', 'Plafond / pic client', 'Durée', 'Tokens/s cumulés', 'Décisions exactes / 19', 'Erreurs'].map(h => <th key={h}>{h}</th>)}</tr></thead>
      <tbody>{samples.map(s => <tr key={s.caseId + ':' + (s.diagnostic?.variant ?? s.prefixExperiment?.mode ?? s.level) + ':' + (s.diagnostic?.repetition ?? 0)}>{diagnosticMode && <td>{s.diagnostic?.variant} / {s.diagnostic?.repetition}</td>}{s.prefixExperiment && <td>{prefixModeLabels[s.prefixExperiment.mode]}</td>}<td>{s.caseId}</td><td>{s.level} / {s.peak}</td><td>{(s.durationMs / 1000).toFixed(1)} s</td>
      <td>{s.tokensPerSecond?.toFixed(1) ?? 'Indisponible'}</td><td>{s.exact} ({s.measured} évaluées)</td><td>{s.errors.join(' · ') || '0'}</td></tr>)}</tbody></table>
      {!diagnosticMode && !prefixMode && <><p>Pic mémoire du processus modèle, à relever sur le serveur pendant chaque série.</p>
      {Array.from(new Set(samples.map(s => s.level))).map(n => <label key={n}>Niveau {n} (Go) <input type="number" min="0" step="any" value={memory[n] ?? ''} onChange={e => setMemory({ ...memory, [n]: e.target.value })}/></label>)}
      </>}
      <button onClick={() => downloadJson(prefixMode ? { schemaVersion: 1, model, profileKey, complete: samples.length === 9, samples } : diagnosticMode ? { schemaVersion: 1, model, profileKey, engine: runMetadata.engine || null, repetitions: runMetadata.repetitions, complete: samples.length === runMetadata.repetitions * 15, samples } : { schemaVersion: 2, model, profileKey, parallelContextMode: 'independent', sequentialContextMode: samples[0]?.granularity === 'subcriterion' ? 'independent' : 'cumulative', samples, peakMemoryGB: memory }, prefixMode ? 'companion-prefixes-multimodaux.json' : diagnosticMode ? 'companion-parallelisme-diagnostic.json' : 'companion-parallelisme.json')}>Exporter la comparaison JSON</button></>}
  </section>;
}
