import { sumGradeScores } from '../../shared/domain/scorePrecision.ts';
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
  const total = sumGradeScores(notebook.questions.map(q => q.maxPoints)).toLocaleString('fr-FR');
  const rows = questionInsights(notebook);
  const flagged = rows.filter(r => r.flagged);
  return <section className="voice-notebook-panel">
    <h3>Analyse par question</h3>
    <div className="question-matrix">
      <table className="voice-results-table"><thead><tr>
        <th>Question</th><th>Barème</th><th>Classe entière</th><th>Meilleures copies</th>
      </tr></thead><tbody>
        {rows.map(({ question:q, index, average, upper, flagged }) =>
          <tr key={q.id} data-flagged={flagged}>
            <th scope="row">{q.numero ?? index+1} · {q.label}</th><td>{q.maxPoints.toLocaleString('fr-FR')} pts</td>
            <td><Rate value={average} /></td><td><Rate value={upper} /></td>
          </tr>)}
      </tbody></table>
    </div>
    <p>Pour chaque question, on compare la classe aux 25 % des copies les mieux notées sur les autres questions (ex æquo inclus, dès 4 copies).
      Un tiret indique une comparaison indisponible.</p>
    <details><summary>Comment lire les alertes ?</summary>
      Dès 8 copies terminées, une question est signalée si la classe obtient au plus 40 % des points
      et les meilleures copies en obtiennent au plus 50 %. Ces repères invitent à vérifier l’énoncé et le barème.
    </details>
    {flagged.map(({ question, index, count, upper, average }) => {
      const zero = redistribute(notebook,index,true);
      const half = redistribute(notebook,index,false);
      return <div key={question.id} className="question-alert">
        <h4>{question.label} · Difficulté fréquente</h4>
        <p>La classe a obtenu en moyenne {average} % des {question.maxPoints.toLocaleString('fr-FR')} points de cette question.
          Les {count} étudiants qui ont le mieux réussi les autres questions ont obtenu ici {upper} % des points en moyenne.</p>
        <p>Si cette difficulté était attendue, vous pouvez garder le barème. Sinon, vérifiez la consigne ou testez un autre poids.</p>
        {simulate && <p>Les points retirés seront répartis entre les autres questions pour garder le devoir sur {total} points.
          Vous verrez les effets avant de décider.</p>}
        {simulate && <div className="ds-action-group">
          <Button variant="secondary" disabled={!zero} onClick={() => zero && simulate(zero)}>Simuler sans cette question (0 pt)</Button>
          <Button disabled={!half} onClick={() => half && simulate(half)}>{half ? "Simuler avec "+half[index].toLocaleString("fr-FR")+" pts" : "Réduire de moitié"}</Button>
        </div>}
      </div>;
    })}
  </section>;
}
