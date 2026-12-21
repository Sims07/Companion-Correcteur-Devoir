import { LocalArrowExperiment } from './LocalArrowExperiment.tsx';
import { BlindGraphRunDetails } from './BlindGraphRunDetails.tsx';
import { ZoomableImage } from '../../../shared/ui/components/ZoomableImage.tsx';
import type { AiModelProfile } from '../../../shared/domain/aiModelProfiles.ts';
import { blindGraphVisionModel, type BlindGraphPromptVariant } from '../../domain/scientificDiagramBlindGraph.ts';
import { Button } from '../../../shared/ui/design-system/index.ts';
import { DesignSystemSelect } from '../../../shared/ui/components/DesignSystemSelect.tsx';
import { DIAGRAM_SENSITIVITY_CASES, scientificDiagramSensitivityPreviewUrl } from '../../domain/scientificDiagramSensitivity.ts';
import { diagramMethodLabels } from '../../domain/scientificDiagramProtocol.ts';

import type { useDiagramBatteries } from './useDiagramBatteries.ts';

interface Props {
  batteries: ReturnType<typeof useDiagramBatteries>;
  selectedProfiles: readonly AiModelProfile[];
  progress: string;
}

export function HistoricalDiagramProtocols({ batteries, selectedProfiles, progress }: Props) {
  const {
    activeProtocol, busy, uploading, stopProtocol, fixtureCount, setFixtureCount,
    fixtureLoading, sensitivityLoading, blindGraphLoading, canRunFixtures,
    sensitivityPromptSelection, setSensitivityPromptSelection, runSensitivity, sensitivityReport,
    downloadSensitivityReport, sensitivityMessage, blindGraphPromptVariant, setBlindGraphPromptVariant,
    canRunBlindGraph, runBlindObservation, blindGraphReport, downloadBlindGraphReport,
    blindGraphIssue, blindGraphMessage,
  } = batteries;
  return <>
    {activeProtocol === 'semantic' && <section id="evaluation-diagram-sensitivity-launch" className="diagram-protocol-fixtures diagram-sensitivity-section" aria-label="Sensibilité sémantique">
      <h4>Compréhension biologique · 6 variantes contrôlées</h4>
      <p>Flèche inversée, mauvaise connexion ou structure mal placée : ce protocole mesure la détection des erreurs et les faux rejets de relations correctes.</p>
      <p className="pilot-evaluation-hint">Protocole indépendant de D/E. Même texte sur les six images : le modèle doit réellement examiner les extrémités et le sens des flèches, ainsi que le contour du noyau. Trois attendus biologiques / 3 points. Les références restent provisoires et ne sont pas communiquées au modèle. Aucun changement à la correction des devoirs.</p>
      <div className="diagram-fixture-run-controls">
        <label htmlFor="diagram-sensitivity-prompt-mode">Stratégie de vérification visuelle</label>
        <DesignSystemSelect id="diagram-sensitivity-prompt-mode"
          value={sensitivityPromptSelection} disabled={busy || sensitivityLoading || fixtureLoading}
          onChange={(event) => setSensitivityPromptSelection(event.currentTarget.value as typeof sensitivityPromptSelection)}>
          <option value="standard">Standard — note directement</option>
          <option value="guided">Questions ciblées — examine les relations avant la note</option>
          <option value="compare">Comparer standard / questions ciblées (mêmes images)</option>
        </DesignSystemSelect>
      </div>
      <div className="diagram-fixture-run-controls">
        <label htmlFor="diagram-semantic-repeat-count">Passages par variante</label>
        <DesignSystemSelect id="diagram-semantic-repeat-count" value={fixtureCount} disabled={busy}
          onChange={(event) => setFixtureCount(event.currentTarget.value === '5' ? 5 : event.currentTarget.value === '3' ? 3 : 1)}>
          <option value={1}>1 passage rapide</option><option value={3}>3 répétitions</option><option value={5}>5 répétitions</option>
        </DesignSystemSelect>
      </div>
      <div className="pilot-evaluation-actions">
        <Button disabled={!canRunFixtures} onClick={() => { void runSensitivity(); }}>Tester les 6 variantes sémantiques</Button>
        {(busy || sensitivityLoading) && <Button variant="secondary" disabled={!busy} onClick={stopProtocol}>Arrêter maintenant</Button>}
        <div className="diagram-fixture-grid diagram-sensitivity-grid">
        {DIAGRAM_SENSITIVITY_CASES.map((testCase) => <article className="diagram-fixture-card" key={testCase.id}>
          <ZoomableImage src={scientificDiagramSensitivityPreviewUrl(testCase.id)} alt={'Relations biologiques — ' + testCase.label} />
          <div className="diagram-fixture-card-body">
            <div className="diagram-fixture-card-title"><strong>{testCase.id} — {testCase.label}</strong><span>{testCase.referenceScore === null ? 'À arbitrer' : testCase.referenceScore + '/3'}</span></div>
            <p>{testCase.description}</p>
          </div>
        </article>)}
      </div>
      {sensitivityReport && <Button variant="secondary" onClick={downloadSensitivityReport}>Exporter les mesures JSON</Button>}
      </div>
      <p className="pilot-evaluation-hint">La méthode et les modèles se choisissent au-dessus ; le nombre de répétitions est celui des schémas intégrés. La comparaison standard / questions ciblées est réalisée par deux séries avec les mêmes PNG préparés une seule fois : ce n’est pas encore une lecture indépendante à l’aveugle. Exécution séquentielle. La variante S5 est indécidable : aucune réponse attendue n’est inventée pour sa première flèche.</p>
      {(sensitivityMessage || (busy && progress)) && <p role="status" className="pilot-evaluation-message">{sensitivityMessage || progress}</p>}
      {sensitivityReport && <section id="evaluation-diagram-sensitivity-results" className="pilot-evaluation-report" aria-label="Résultats de sensibilité sémantique">
        <div className="pilot-evaluation-report-head">
          <div><h4>Mesures de sensibilité</h4><p>Une erreur n’est détectée que si le témoin est reconnu et la variante fautive rejetée. Les résultats indécidables restent hors du dénominateur.</p></div>
        </div>
        <div className="pilot-evaluation-table-scroll">
          <table className="pilot-evaluation-table">
            <thead><tr><th>Configuration</th><th>Parcours</th><th>Consigne</th><th>Mutations détectées</th><th>Non mesurables</th><th>Réponses correctes sur témoins</th><th>Faux positifs témoins</th><th>Disposition préservée</th><th>Abstentions</th></tr></thead>
            <tbody>{sensitivityReport.statistics.map((item) => <tr key={item.profileId + '-' + item.method + '-' + item.promptMode}>
              <th scope="row">{item.profileId}</th>
              <td>{item.method in diagramMethodLabels ? diagramMethodLabels[item.method as keyof typeof diagramMethodLabels] : item.method}</td>
              <td>{item.promptMode === 'guided' ? 'Questions ciblées' : 'Standard'}</td>
              <td>{item.sensitivityHits}/{item.sensitivityTrials}</td>
              <td>{item.sensitivityUnknown}</td>
              <td>{item.correctControls}/{item.controlObservations}</td>
              <td>{item.falsePositiveCount}</td>
              <td>{item.layoutPreserved}/{item.layoutChecks}</td>
              <td>{item.abstentions}/{item.readingsCount}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <p className="pilot-evaluation-hint">{sensitivityReport.limitations}</p>
      </section>}
    </section>}
    {activeProtocol === 'graph' && <section id="evaluation-diagram-graph-launch" className="diagram-protocol-fixtures diagram-sensitivity-section" aria-label="Extraction du graphe de relations">
      <h4>Observer un graphe de relations avant le barème</h4>
      <LocalArrowExperiment />
      <p>Ce protocole évite d’injecter la réponse scientifique attendue dans la consigne de lecture.</p>
      <p className="pilot-evaluation-hint">Le modèle Vision reçoit le dessin et, en lecture assistée, les positions et directions des pointes détectées. Il vérifie sur l’image les éléments suivants : noms dessinés, extrémités/pointe des flèches, inclusion des structures. Il ne reçoit ni la consigne de biologie, ni le barème, ni les trois attendus. Le logiciel compare ensuite le graphe extrait aux références S0–S5. Aucune correction de copie n’est modifiée.</p>
      <div className="diagram-fixture-run-controls">
        <label htmlFor="diagram-blind-prompt-variant">Consigne de lecture du graphe</label>
        <DesignSystemSelect id="diagram-blind-prompt-variant"
          value={blindGraphPromptVariant} disabled={busy || blindGraphLoading}
          onChange={(event) => setBlindGraphPromptVariant(event.currentTarget.value as BlindGraphPromptVariant)}>
          <option value="pixel-leaders-v1">Détection des longs traits · version #438</option>
          <option value="pixel-arrows">Lecture avec les pointes détectées dans l’image</option>
          <option value="baseline">Référence actuelle — lecture standard</option>
          <option value="isolated-arrows-outside">Ancienne expérimentation — consigne renforcée (sans gain observé)</option>
          <option value="recheck-arrows">Nouvel essai A — relire chaque flèche séparément</option>
          <option value="recheck-contours">Nouvel essai B — relire uniquement les contours</option>
        </DesignSystemSelect>
      </div>
      <div className="diagram-fixture-run-controls">
        <label htmlFor="diagram-graph-repeat-count">Passages par schéma</label>
        <DesignSystemSelect id="diagram-graph-repeat-count" value={fixtureCount} disabled={busy}
          onChange={(event) => setFixtureCount(event.currentTarget.value === '5' ? 5 : event.currentTarget.value === '3' ? 3 : 1)}>
          <option value={1}>1 passage rapide</option><option value={3}>3 répétitions</option><option value={5}>5 répétitions</option>
        </DesignSystemSelect>
      </div>
      <div className="pilot-evaluation-actions">
        <Button disabled={!canRunBlindGraph} onClick={() => { void runBlindObservation(); }}>
          Extraire les relations des 6 schémas
        </Button>
        <Button variant="secondary" disabled={!canRunBlindGraph || blindGraphPromptVariant === 'recheck-arrows' || blindGraphPromptVariant === 'recheck-contours'} onClick={() => { void runBlindObservation(true); }}>
          Tester avec agrandissement ciblé
        </Button>
        {(busy || blindGraphLoading) && <Button variant="secondary" disabled={!busy} onClick={stopProtocol}>Arrêter maintenant</Button>}
        {blindGraphReport && <Button variant="secondary" onClick={downloadBlindGraphReport}>Exporter l’analyse du graphe JSON</Button>}
      </div>
       <details className="diagram-lab-explanation"><summary>Protocole détaillé</summary><p className="pilot-evaluation-hint">Pour comparer avec Qwen 3.5 4B : lancez d'abord « Référence actuelle » (sans agrandissement), puis « Nouvel essai A » et « Nouvel essai B » séparément, avec le même profil et une seule répétition. Chaque méthode exporte son propre JSON. A relit jusqu’à deux flèches, même déclarées certaines ; le recadrage est tenté si Vision fournit une zone, sinon l’image entière est relue et ce repli est compté. B effectue un appel distinct d’inventaire des contours. La correction des devoirs n’est pas affectée.</p>
      <p className="pilot-evaluation-hint">Le mode d’agrandissement peut ajouter jusqu’à deux appels au fournisseur sélectionné. Si une zone n’est pas localisable, elle reste indécidable.</p>
      <p className="pilot-evaluation-hint">Les six schémas sont traités séquentiellement. La conclusion peut rester indécidable si les flèches sont mal lues.</p>
      </details>
       {selectedProfiles.length > 0 && <p className="pilot-evaluation-hint">
        Modèle réellement envoyé aux six schémas : <strong>{selectedProfiles.map((profile) =>
          profile.name + ' → ' + (blindGraphVisionModel(profile) || 'aucun modèle')).join(' · ')}</strong>.
        Pour en changer, modifiez « Modèle de lecture des images » dans les options avancées et enregistrez le profil.
      </p>}
      {blindGraphIssue && !busy && !uploading && !fixtureLoading && !sensitivityLoading && !blindGraphLoading &&
        <p className="pilot-evaluation-hint" role="status">{blindGraphIssue}</p>}
      {(blindGraphMessage || (busy && progress)) &&
        <p role="status" className="pilot-evaluation-message">{blindGraphMessage || progress}</p>}
      {blindGraphReport && <section id="evaluation-diagram-graph-results" className="pilot-evaluation-report" aria-label="Résultats du graphe visuel indépendant">
        <h4>Lecture indépendante — relations effectivement observées</h4>
        <p>Consigne utilisée : <strong>{({
          baseline: 'Référence actuelle',
          'isolated-arrows-outside': 'Ancienne consigne renforcée',
          'pixel-leaders-v1': 'Détection des longs traits · version #438',
          'pixel-arrows': 'Lecture avec les pointes détectées dans l’image',
          'recheck-arrows': 'Nouvel essai A — seconde lecture des flèches',
          'recheck-contours': 'Nouvel essai B — seconde lecture des contours',
        } as Record<BlindGraphPromptVariant, string>)[blindGraphReport.promptVariant]}</strong>.</p>
        <p>Sorties valides : {blindGraphReport.cases.flatMap((item) => item.experiments).filter((run) => run.status === 'success').length}
          /{blindGraphReport.cases.flatMap((item) => item.experiments).length}.
          Les rejets et les relations indécidables ne prouvent pas une erreur scientifique. Le total des bonnes relations inclut les liens inchangés des schémas modifiés.</p>
        <div className="pilot-evaluation-table-scroll">
          <table className="pilot-evaluation-table">
            <thead><tr><th>Profil</th><th>Mutations détectées</th><th>Non mesurables</th><th>Bonnes relations rejetées</th><th>Bonnes relations indécidables</th><th>Faux positifs témoins</th><th>Abstentions</th></tr></thead>
            <tbody>{blindGraphReport.statistics.map((item) =>
              <tr key={item.profileId}>
                <th scope="row">{item.profileId}</th>
                <td>{item.sensitivityHits}/{item.sensitivityTrials}</td>
                <td>{item.sensitivityUnknown}</td>
                <td>{item.correctRelationRejections}/{item.correctRelationCount}</td>
                <td>{item.correctRelationAbstentions}/{item.correctRelationCount}</td>
                <td>{item.falsePositiveCount}/{item.controlObservations}</td>
                <td>{item.abstentions}/{item.readingsCount}</td>
              </tr>)}</tbody>
          </table>
        </div>
        <details>
          <summary>Décisions observées par schéma</summary>
          {blindGraphReport.cases.map((item) => <div key={item.caseId}>
            <strong>{item.label}</strong>
            {item.experiments.map((run, index) => <BlindGraphRunDetails
              key={run.profileId + '-' + index} run={run} gold={item.gold} />)}
          </div>)}
        </details>
        <p className="pilot-evaluation-hint">{blindGraphReport.limitations}</p>
      </section>}
    </section>}
  </>;
}
