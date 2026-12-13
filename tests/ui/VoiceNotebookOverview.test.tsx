import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { createNotebook } from '../../src/correction/domain/voiceNotebook.ts';
import { readNotebookResults } from '../../src/correction/domain/voiceNotebookResults.ts';
import { VoiceNotebookOverview } from '../../src/correction/ui/VoiceNotebookOverview.tsx';

it('reports incomplete work separately from untouched copies and counts a completed zero', () => {
  const notebook = createNotebook('ds', ['a', 'b'].map(id => ({ id, label: id, maxPoints: 5 })));
  notebook.copies = [{ id: '1', label: 'A', points: { a: 0 } }, { id: '2', label: 'B', points: {} },
    { id: '3', label: 'C', points: { a: 0, b: 0 } }];
  const html = renderToStaticMarkup(<VoiceNotebookOverview notebook={notebook} results={readNotebookResults(notebook)} />);
  expect(html).toContain('1 à compléter');
  expect(html).toContain('1 copie entièrement notée sur 3');
  expect(html).toContain('0,00 / 10');
});
