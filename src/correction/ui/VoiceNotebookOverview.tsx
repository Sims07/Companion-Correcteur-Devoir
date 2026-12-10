import type { Notebook } from '../domain/voiceNotebook.ts';
import { readNotebookProgress, type readNotebookResults } from '../domain/voiceNotebookResults.ts';

const averageNumber = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const scoreNumber = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 4 });

export function VoiceNotebookOverview({ notebook, results }: {
  notebook: Notebook;
  results: ReturnType<typeof readNotebookResults>;
}) {
  const { average, completed, max, rows } = results;
  const progress = readNotebookProgress(notebook);
  const x = (index: number) => 6 + index * 228 / Math.max(progress.length - 1, 1);
  const y = (score: number) => 51 - score * 44 / max;
  const scale = scoreNumber.format(max);
  const first = progress[0];
  const last = progress.at(-1);
  const showTrend = !!first && !!last && progress.length > 1 && max > 0;
  const copyCount = (count: number) => `${count} ${count === 1 ? 'copie' : 'copies'}`;
  const describe = ({ completed: count, total }: (typeof progress)[number]) =>
    count ? `${averageNumber.format(total / count)} / ${scale} (${copyCount(count)})` : 'aucune copie notée';

  return <section className="voice-notebook-overview" aria-labelledby="voice-notebook-average">
    <div>
      <h3 id="voice-notebook-average">Moyenne du devoir</h3>
      <p className="voice-notebook-average-value">{average === null ? '—' : `${averageNumber.format(average)} / ${scale}`}</p>
      <p className="voice-notebook-muted">{completed} {completed === 1 ? 'copie entièrement notée' : 'copies entièrement notées'} sur {rows.length}</p>
    </div>
    {showTrend && <figure className="voice-notebook-trend">
      <figcaption className="voice-notebook-muted">Évolution de la moyenne</figcaption>
      <svg viewBox="0 0 240 56" role="img"
        aria-label={`De ${describe(first)} à ${describe(last)}, sur ${progress.length} relevés. Échelle de 0 à ${scale}.`}>
        <path className="voice-notebook-trend-base" d="M6 51H234" />
        {progress.map((entry, index) => {
          if (!entry.completed) return null;
          const previous = progress[index - 1];
          const position = y(entry.total / entry.completed);
          return <g key={entry.revision}>
            {previous?.completed && <line x1={x(index - 1)} y1={y(previous.total / previous.completed)} x2={x(index)} y2={position} />}
            <circle cx={x(index)} cy={position} r={progress.length > 28 ? 1.4 : 3} />
          </g>;
        })}
      </svg>
      <div className="voice-notebook-trend-labels" aria-hidden="true">
        <span>{copyCount(first.completed)}</span><span>{copyCount(last.completed)}</span>
      </div>
    </figure>}
  </section>;
}
