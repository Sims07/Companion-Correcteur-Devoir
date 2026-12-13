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
