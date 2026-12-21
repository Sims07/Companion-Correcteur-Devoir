import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { notebookSections } from '../../src/correction/domain/notebookSections.ts';
import { NotebookQueue } from '../../src/correction/ui/NotebookQueue.tsx';

it('keeps standalone questions and distinguishes an empty group from an awarded zero', () => {
  const parent = { id: 'p', label: 'Phase' };
  const sections = notebookSections([
    { id: 'a', label: 'Identifier', maxPoints: 0.1, parent },
    { id: 'b', label: 'Justifier', maxPoints: 0.2, parent },
    { id: 'p', label: 'Phase', maxPoints: 2 },
  ], { a: 0 });
  expect(sections).toMatchObject([{ maximum: 0.3, total: 0, missing: 1 }, { maximum: 2, total: null, missing: 1 }]);
});

it('limits live progress and review counts to the matching assignment', () => {
  const jobs = [
    { assignmentId: 'other', label: 'Autre copie', status: 'processing' },
    { assignmentId: 'ds', label: 'Copie 19', status: 'processing', phase: 'grading',
      progress: { completedCriteria: 12, totalCriteria: 20 } },
    { assignmentId: 'ds', status: 'ready' }, { assignmentId: 'ds', status: 'pending' },
  ] as Parameters<typeof NotebookQueue>[0]['jobs'];
  const html = renderToStaticMarkup(<NotebookQueue jobs={jobs} assignmentId="ds" />);
  expect(html).toContain('Copie 19');
  expect(html).toContain('12/20 critères');
  expect(html).toContain('1 en attente · 1 à vérifier');
  expect(html).not.toContain('Autre copie');
  expect(renderToStaticMarkup(<NotebookQueue jobs={jobs} assignmentId="empty" />)).toBe('');
});
