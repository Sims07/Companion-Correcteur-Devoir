import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { createNotebook } from '../../src/correction/domain/voiceNotebook.ts';
import { VoiceNotebookResults } from '../../src/correction/ui/VoiceNotebookResults.tsx';

it('shows only the two summary charts, keeps the printed numbers and displays percentages next to colours', () => {
  const notebook = createNotebook('ds', ['a', 'b', 'c'].map((id, i) => ({ id, label: id, numero: '2.' + (i + 1), maxPoints: 10 })));
  notebook.copies = ['1', '2'].map(id => ({ id, label: id, points: { a: 7, b: 5, c: 4 } }));
  const html = renderToStaticMarkup(<VoiceNotebookResults notebook={notebook} title="DS" />);
  expect(html).toContain('Réussite par question');
  expect(html).toContain('Répartition des notes');
  expect(html).toContain('Statistiques détaillées');
  expect(html).not.toContain('Boîte à moustaches');
  expect(html).toContain('2.1 / 10');
  for (const [level, percent] of [['high', 70], ['middle', 50], ['low', 40]]) {
    expect(html).toContain(`data-rate="${level}"`);
    expect(html).toContain(`${percent} %`);
  }
});

it('identifies copies crossing below the pass mark in a simulation', async () => {
  const { ScaleImpact } = await import('../../src/correction/ui/ScaleImpact.tsx');
  const notebook = createNotebook('ds', ['a','b'].map(id => ({ id, label:id, maxPoints:5 })));
  notebook.copies = [{ id:'1', label:'Mia', points:{ a:0,b:5 } }];
  const html = renderToStaticMarkup(<ScaleImpact notebook={notebook} changes={new Map([['a',15]])} />);
  expect(html).toContain('Passe sous 10/20');
  expect(html).toContain('Mia');
});

it('offers simulations only for questions with low success in both groups', async () => {
  const { QuestionInsights } = await import('../../src/correction/ui/QuestionInsights.tsx');
  const notebook = createNotebook('ds', ['a','b'].map(id => ({ id, label:id, maxPoints:10 })));
  notebook.copies = Array.from({length:8},(_,i) => ({ id:String(i),label:'Copie '+i,points:{a:1,b:i} }));
  const html = renderToStaticMarkup(<QuestionInsights notebook={notebook} simulate={() => {}} />);
  expect(html).toContain('<h4>1 · a</h4>');
  expect(html).not.toContain('<h4>2 · b</h4>');
  expect(html).toContain('Comment lire ce tableau ?');
  expect(html).toContain('une question est surlignée');
  expect(html).toContain('les 2 meilleures copies');
  expect(html).not.toMatch(/alerte/i);
  expect(html).toContain('Simuler sans cette question');
});

it('shows small losses hidden by rounding a grade out of 21', async () => {
  const { ScaleImpact } = await import('../../src/correction/ui/ScaleImpact.tsx');
  const notebook = createNotebook('ds',[{id:'a',label:'A',maxPoints:14},{id:'b',label:'B',maxPoints:7}]);
  notebook.copies = [{id:'1',label:'Ron',points:{a:13.76,b:0}}];
  const html = renderToStaticMarkup(<ScaleImpact notebook={notebook} changes={new Map([['a',13.99],['b',7.01]])} />);
  expect(html).toContain('13,105');
  expect(html).toContain('13,095');
  expect(html).toContain('−0,010');
});

it('identifies the active notebook section and keeps the assessment date on the statistics page', () => {
  const notebook = createNotebook('ds', [{ id: 'q', label: 'Mitose', maxPoints: 5 }]);
  const html = renderToStaticMarkup(<VoiceNotebookResults gradebook notebook={notebook} title="DS"
    date={<time dateTime="2026-12-14">14 décembre 2026</time>} onRubric={() => {}} />);
  expect(html).toContain('14 décembre 2026');
  expect(html).toMatch(/aria-pressed="true"[^>]*>Statistiques</);
  expect(html).toMatch(/aria-pressed="false"[^>]*>Saisie des notes</);
  expect(html).toContain('>Barème</button>');
});
