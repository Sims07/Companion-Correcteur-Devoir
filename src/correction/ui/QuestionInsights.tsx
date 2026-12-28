import { isBonus, eligible } from '../domain/notebookBonus.ts';
import { sumGradeScores } from '../../shared/domain/scorePrecision.ts';
import { Button } from '../../shared/ui/design-system/index.ts';
import type { Notebook, NotebookQuestion } from '../domain/voiceNotebook.ts';
import { questionInsights, redistribute } from '../domain/questionInsights.ts';

function questionTitle(question: NotebookQuestion, index: number) {
  return `${question.numero ?? index + 1} · ${question.label}`;
}

function Rate({ value }: { value: number | null }) {
  return value === null ? <>—</> : <div className="question-rate">
    <span className="voice-results-distribution-track" aria-hidden="true"><span style={{ inlineSize:value + '%' }} /></span>
    {value} %
  </div>;
}

export function QuestionInsights({ notebook, simulate, bonus }: { bonus?: (id:string) => void; notebook: Notebook; simulate?: (values:number[]) => void }) {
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
            <th scope="row">{questionTitle(q, index)}
              {isBonus(notebook,q.id) ? ' · Bonus' : bonus && q.maxPoints > 0 && eligible(notebook,q.id).length > 0 &&
                <Button variant="quiet" aria-label={'Passer en bonus · ' + q.label} onClick={() => bonus(q.id)}>Passer en bonus</Button>}</th><td>{q.maxPoints.toLocaleString('fr-FR')} pts</td>
            <td><Rate value={average} /></td><td><Rate value={upper} /></td>
          </tr>)}
      </tbody></table>
    </div>
    <details>
      <summary>Comment lire ce tableau ?</summary>
      <p>Les pourcentages indiquent la part des points obtenus en moyenne pour chaque question.
        Par exemple, 60 % sur une question à 5 points, c’est 3 points sur 5.</p>
      <p>« Classe entière » regroupe toutes les copies terminées. « Meilleures copies » regroupe les 25 % des copies
        les mieux notées sur les autres questions, ex æquo inclus.</p>
      {rows.some(row => row.upper === null) && <p>Un tiret indique que le résultat est indisponible.
        Pour comparer les deux groupes, il faut au moins 4 copies terminées et pouvoir les départager.</p>}
      {flagged.length > 0 && <p>À partir de 8 copies terminées, une question est surlignée si la classe obtient
        au plus 40 % des points et les meilleures copies au plus 50 %.</p>}
    </details>
    {flagged.map(({ question, index, count, upper, average }) => {
      const zero = redistribute(notebook,index,true);
      const half = redistribute(notebook,index,false);
      return <div key={question.id} className="question-alert">
        <h4>{questionTitle(question, index)}</h4>
        <p>Sur cette question, la classe a obtenu en moyenne {average} % des points, contre {upper} % pour les {count} meilleures copies.</p>
        {simulate && !notebook.bonus && <p>Vous pouvez tester un autre barème. Les points retirés seront répartis entre les autres questions
          pour garder le devoir sur {total} points.</p>}
        {simulate && !notebook.bonus && <div className="ds-action-group">
          <Button variant="secondary" disabled={!zero} onClick={() => zero && simulate(zero)}>Simuler sans cette question</Button>
          <Button disabled={!half} onClick={() => half && simulate(half)}>{half ? "Simuler cette question sur "+half[index].toLocaleString("fr-FR")+" pts" : "Réduire de moitié"}</Button>
        </div>}
      </div>;
    })}
  </section>;
}
