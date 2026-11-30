import type { summarizeDiagramDecisions } from '../../domain/scientificDiagramProtocol.ts';

type Metrics = ReturnType<typeof summarizeDiagramDecisions> & {
  wronglyAwardedPoints?: number;
  scoreDelta?: number | null;
};

const number = (value: number | null | undefined) => value == null ? '—' : value.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
const percent = (value: number | null) => value === null ? '—' : number(100 * value) + ' %';

export function DiagramDecisionHybridDetails({ metrics: m, repetition }: { metrics: Metrics; repetition: number }) {
  return <details className="diagram-protocol-diagnostic">
    <summary>Passage {repetition} · {m.fastCount} validations rapides · {m.falseA}/{m.referenceACount} faux positifs A mesurés</summary>
    <p>Justesse initiale {percent(m.initialAccuracy)} · finale {percent(m.finalAccuracy)} · après génération {percent(m.generativeAccuracy)} · couverture {percent(m.coverage)}</p>
    <p>Faux positifs A {percent(m.falseARate)} · points attribués à tort {number(m.wronglyAwardedPoints)} · écart de note {number(m.scoreDelta)} · demandes à l’enseignant {m.teacherReviewCount}</p>
    <p>{m.requestCount} requêtes · {m.avoidedGenerativeRequests} générations évitées · {m.generativeFallbacks} analyses complémentaires · {m.peakActiveWorkers} unités actives au maximum</p>
    <p>{number(m.wallMs / 1000)} s écoulées · décision moyenne {number(m.meanDecisionMs)} ms · médiane {number(m.medianDecisionMs)} ms</p>
    <p>Tokens entrée / sortie / cache · décision {number(m.decisionTokens.input)} / {number(m.decisionTokens.output)} / {number(m.decisionTokens.cached)} · génération {number(m.generativeTokens.input)} / {number(m.generativeTokens.output)} / {number(m.generativeTokens.cached)}</p>
    <p>Zooms demandés {number(m.zoom.requested)} · réalisés {number(m.zoom.prepared)} · rejetés {number(m.zoom.rejected)}</p>
    <table className="pilot-evaluation-table">
      <caption>Matrice de confusion de la décision initiale</caption>
      <thead><tr><th scope="col">Référence</th>{Object.keys(m.counts).map(letter => <th scope="col" key={letter}>{letter} ({m.counts[letter as keyof typeof m.counts]})</th>)}</tr></thead>
      <tbody>{Object.entries(m.confusion).map(([reference, counts]) =>
        <tr key={reference}><th scope="row">{reference}</th>{Object.entries(counts).map(([letter, count]) => <td key={letter}>{count}</td>)}</tr>)}</tbody>
    </table>
    <table className="pilot-evaluation-table">
      <caption>Parcours par sous-critère</caption>
      <thead><tr><th>Attendu</th><th>Décision</th><th>Analyse</th><th>Résultat</th><th>Points</th></tr></thead>
      <tbody>{m.paths.map(path => <tr key={path.key}>
        <th scope="row">{path.title}</th>
        <td>{path.initial ?? (path.probed ? 'Inexploitable' : '—')} · {number(path.decisionMs)} ms</td>
        <td>{path.fast ? 'Validation rapide' : number(path.generativeMs) + ' ms'}</td>
        <td>{path.final ?? 'À évaluer'}</td><td>{number(path.awardedPoints)} / {number(path.maxPoints)}</td>
      </tr>)}</tbody>
    </table>
  </details>;
}
