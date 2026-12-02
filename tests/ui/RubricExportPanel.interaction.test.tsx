// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import { RubricExportPanel } from '../../src/correction/ui/components/RubricExportPanel.tsx';
import type { Rubric } from '../../src/correction/domain/rubric.ts';

it('preserves selected criteria on title changes and resets when criterion identities change', async () => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const rubric: Rubric = { title: 'Barème', criteria: [
    { id: 'a', title: 'A', description: '', maxPoints: 1 },
    { id: 'b', title: 'B', description: '', maxPoints: 1 },
  ] };
  const choices = () => [...host.querySelectorAll<HTMLInputElement>('.rubric-export-criteria input')];
  try {
    await act(async () => root.render(<RubricExportPanel rubric={rubric} />));
    await act(async () => choices()[0].click());
    expect(choices().map(input => input.checked)).toEqual([false, true]);
    await act(async () => root.render(<RubricExportPanel rubric={{ ...rubric, criteria: rubric.criteria.map(item => ({ ...item, title: item.title + ' modifié' })) }} />));
    expect(choices().map(input => input.checked)).toEqual([false, true]);
    await act(async () => root.render(<RubricExportPanel rubric={{ ...rubric, criteria: [{ ...rubric.criteria[0], id: 'new' }] }} />));
    expect(choices().map(input => input.checked)).toEqual([true]);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
