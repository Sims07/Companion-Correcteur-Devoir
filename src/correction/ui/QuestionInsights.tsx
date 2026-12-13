import { Button } from '../../shared/ui/design-system/index.ts';
import type { Notebook } from '../domain/voiceNotebook.ts';
import { questionInsights, redistribute } from '../domain/questionInsights.ts';

function Rate({ value }: { value: number | null }) {
  return value === null ? <>—</> : <div className="question-rate">
    <span className="voice-results-distribution-track" aria-hidden="true"><span style={{ inlineSize:value + '%' }} /></span>
    {value} %
  </div>;
}

export function QuestionInsights({ notebook, simulate }: { notebook: Notebook; simulate?: (values:number[]) => void }) {
  const rows = questionInsights(notebook);
  const flagged = rows.filter(r => r.flagged);
  return <section className="voice-notebook-panel">
    <h3>Analyse par question</h3>
    <div className="question-matrix">
      <table className="voice-results-table"><thead><tr>
        <th>Question</th><th>Barème</th><th>Réussite moyenne</th><th>Quart supérieur</th>
      </tr></thead><tbody>
        {rows.map(({ question:q, index, average, upper, flagged }) =>
          <tr key={q.id} data-flagged={flagged}>
            <th scope="row">{q.numero ?? index+1} · {q.label}</th><td>{q.maxPoints.toLocaleString('fr-FR')} pts</td>
            <td><Rate value={average} /></td><td><Rate value={upper} /></td>
          </tr>)}
      </tbody></table>
    </div>
    <p>Quart supérieur calculé sur les autres questions dès 4 copies terminées, ex æquo inclus.
      Un tiret indique une comparaison indisponible.</p>
    <details><summary>Comment lire les alertes ?</summary>
      Dès 8 copies terminées, une question est signalée si la classe obtient au plus 40 % des points
      et le quart supérieur au plus 50 %. Ces repères invitent à vérifier l’énoncé et le barème.
    </details>
    {flagged.map(({ question, index, count, upper }) => {
      const zero = redistribute(notebook,index,true);
      const half = redistribute(notebook,index,false);
      return <div key={question.id} className="question-alert">
        <h4>{question.label} · À examiner</h4>
        <p>Les {count} meilleures copies sur le reste du devoir obtiennent en moyenne {upper} % des points ici.</p>
        {simulate && <div className="ds-action-group">
          <Button variant="secondary" disabled={!zero} onClick={() => zero && simulate(zero)}>Simuler la neutralisation</Button>
          <Button disabled={!half} onClick={() => half && simulate(half)}>Simuler une baisse de moitié</Button>
        </div>}
      </div>;
    })}
  </section>;
}
