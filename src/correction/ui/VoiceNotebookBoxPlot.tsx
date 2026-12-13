import { useId } from 'react';
import type { readNotebookBoxPlot } from '../domain/voiceNotebookResults.ts';

const number = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 4 });

export function VoiceNotebookBoxPlot({ summary, max }: {
  summary: NonNullable<ReturnType<typeof readNotebookBoxPlot>>;
  max: number;
}) {
  const title = useId();
  const { minimum, lowerQuartile, median, upperQuartile, maximum } = summary;
  // The axis is always the full grading scale, not just the observed range.
  const x = (score: number) => 6 + 988 * score / max;
  const ticks = Array.from({ length: 5 }, (_, i) => i * max / 4);
  return <figure className="voice-results-boxplot" aria-labelledby={title}>
    <figcaption id={title}>Boîte à moustaches</figcaption>
    <svg className="voice-results-boxplot-graphic" viewBox="0 0 1000 52" preserveAspectRatio="none" aria-hidden="true">
      <path className="voice-results-boxplot-axis" d="M6 45H994" vectorEffect="non-scaling-stroke" />
      {ticks.map(tick => <path key={tick} className="voice-results-boxplot-axis"
        d={`M${x(tick)} 42v6`} vectorEffect="non-scaling-stroke" />)}
      <g className="voice-results-boxplot-whiskers">
        <path d={`M${x(minimum)} 21H${x(maximum)} M${x(minimum)} 13v16 M${x(maximum)} 13v16`} vectorEffect="non-scaling-stroke" />
      </g>
      {lowerQuartile < upperQuartile && <rect className="voice-results-boxplot-box"
        x={x(lowerQuartile)} y="7" width={x(upperQuartile) - x(lowerQuartile)} height="28" vectorEffect="non-scaling-stroke" />}
      <path className="voice-results-boxplot-median" d={`M${x(median)} 7v28`} vectorEffect="non-scaling-stroke" />
    </svg>
    <div className="voice-results-boxplot-ticks" aria-hidden="true">
      {ticks.map(tick => <span key={tick}>{number.format(tick)}</span>)}
    </div>
    <dl className="voice-results-boxplot-values" aria-label="Valeurs de la boîte à moustaches">
      {([['Minimum', minimum], ['Q1', lowerQuartile], ['Médiane', median], ['Q3', upperQuartile], ['Maximum', maximum]] as const).map(([label, value]) =>
        <div key={label}><dt>{label}</dt><dd>{number.format(value)}</dd></div>)}
    </dl>
    <details className="voice-results-boxplot-help">
      <summary>Comment lire ce graphique ?</summary>
      <p className="voice-results-caption">La boîte va du premier au troisième quartile. Le trait dans la boîte marque la médiane. Les moustaches vont de la note la plus basse à la plus haute.</p>
    </details>
  </figure>;
}
