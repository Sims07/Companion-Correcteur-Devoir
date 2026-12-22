import { notebookSummary, type NotebookJob } from '../domain/notebookSummary.ts';
import type { Notebook } from '../domain/voiceNotebook.ts';
import { readNotebookProgress, type readNotebookResults } from '../domain/voiceNotebookResults.ts';

const averageNumber = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const scoreNumber = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 4 });

export function VoiceNotebookOverview({ notebook, results, pendingJobs = [], compact = false }: {
  compact?: boolean;
  pendingJobs?: readonly NotebookJob[];
  notebook: Notebook;
  results: ReturnType<typeof readNotebookResults>;
}) {
  const { average, completed, max, rows } = results;
  const incomplete = rows.filter(row => row.answered && row.total === null).length;
  const scale = scoreNumber.format(max);
  const { count, finished: complete } = notebookSummary(notebook, results, pendingJobs);
  const pendingCopies = pendingJobs.length;
  const summary = rows.length === 0
    ? pendingCopies ? pendingCopies + (pendingCopies === 1 ? ' copie à suivre' : ' copies à suivre') : 'Aucune copie'
    : `${completed}/${count} ${count === 1 ? 'copie notée' : 'copies notées'}`;

  return <section className="voice-notebook-overview" aria-labelledby="voice-notebook-average">
    <div className="voice-completion">
      {compact ? <strong>
        {complete && <span aria-hidden="true">✓ </span>}{summary}
      </strong> : <strong>{completed} {completed === 1 ? 'copie entièrement notée' : 'copies entièrement notées'} sur {count}</strong>}
      <progress value={completed} max={count || 1} aria-label="Copies terminées" />
    </div>
    {incomplete > 0 && <strong className="voice-incomplete">{incomplete} à compléter</strong>}
    <div className="voice-average">
      <h3 id="voice-notebook-average" aria-label="Moyenne du devoir">Moyenne</h3>
      <strong>{average === null ? '—' : `${averageNumber.format(average)} / ${scale}`}</strong>
    </div>
    {!compact && <AverageTrend notebook={notebook} max={max} scale={scale} />}
  </section>;
}

function AverageTrend({ notebook, max, scale }: { notebook: Notebook; max: number; scale: string }) {
  const progress = readNotebookProgress(notebook);
  const x = (index: number) => 6 + index * 228 / Math.max(progress.length - 1, 1);
  const y = (score: number) => 51 - score * 44 / max;
  const first = progress[0];
  const last = progress.at(-1);
  const showTrend = !!first && !!last && progress.length > 1 && max > 0;
  const copyCount = (count: number) => `${count} ${count === 1 ? 'copie' : 'copies'}`;
  const describe = ({ completed: count, total }: (typeof progress)[number]) =>
    count ? `${averageNumber.format(total / count)} / ${scale} (${copyCount(count)})` : 'aucune copie notée';

  if (!showTrend) return null;
  return <figure className="voice-notebook-trend">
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
  </figure>;
}
