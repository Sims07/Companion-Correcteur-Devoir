/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { SimpleRubricPanel } from '../../src/correction/ui/components/SimpleRubricPanel.tsx';
import type { RubricCriterion } from '../../src/correction/domain/rubric.ts';

it('displays independent questions inside an unnumbered group and derives its maximum after editing', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const onReplace = vi.fn();
  const criteria: RubricCriterion[] = [{ id: 'group', title: 'Cellule', description: '', maxPoints: 5, subcriteria: [
    { id: 'first', questionNumber: '3', title: 'Observation', description: '', maxPoints: 2 },
    { id: 'next', questionNumber: '4', title: 'Justification', description: '', maxPoints: 3 },
  ] }];
  const input = (label: string) => host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
  await act(async () => root.render(<SimpleRubricPanel criteria={criteria} disabled={false} locked={false}
    importer={null} canOpenNotebook onReplace={onReplace} onEdit={vi.fn()} onRemove={vi.fn()} />));
  try {
    expect(host.textContent).toContain('Partie · 2 sous-questions');
    expect(host.querySelector('output')?.textContent).toContain('Sous-total : 5 pts');
    expect(input('Points max. question 1')).toBeNull();
    expect(host.textContent).toContain('Ajouter une sous-question');
    expect(input('Numéro de la sous-question 1.1').value).toBe('3');
    expect(input('Numéro de la sous-question 1.2').value).toBe('4');
    expect(host.textContent).toContain('Total : 5 points');
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Supprimer la sous-question 3"]')!.click());
    expect(onReplace).toHaveBeenCalledWith([{ ...criteria[0], maxPoints: 3, subcriteria: [criteria[0].subcriteria![1]] }]);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it('keeps a flat rubric in the classic editable table without a subtotal', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const criteria: RubricCriterion[] = [
    { id: 'a', title: 'Observer', description: '', maxPoints: 2 },
    { id: 'b', title: 'Conclure', description: '', maxPoints: 3 },
  ];
  try {
    await act(async () => root.render(<SimpleRubricPanel criteria={criteria} disabled={false} locked={false}
      importer={null} canOpenNotebook onReplace={vi.fn()} onEdit={vi.fn()} onRemove={vi.fn()} />));
    expect(host.querySelectorAll('table')).toHaveLength(1);
    expect(host.querySelector('output')).toBeNull();
    const points = host.querySelector<HTMLInputElement>('[aria-label="Points max. question 2"]');
    expect(points?.value).toBe('3');
    expect(points?.disabled).toBe(false);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
