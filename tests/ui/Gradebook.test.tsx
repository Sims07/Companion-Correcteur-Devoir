import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { NotebookFrame, NotebookTabs } from '../../src/correction/ui/NotebookTabs.tsx';
import { Gradebook } from '../../src/correction/ui/Gradebook.tsx';
import { createNotebook } from '../../src/correction/domain/voiceNotebook.ts';
import type { AssignmentCardProfile } from '../../src/correction/ui/AssignmentsHome.tsx';
import type { VoiceNotebookPort } from '../../src/correction/ports/voiceNotebook.ts';

it('isolates the selected cohort, paginates corrections and shows actual denominators from the notebook', () => {
  const notebook = createNotebook('6', [{ id: 'q', label: 'Mitose', maxPoints: 7 }]);
  notebook.copies = [{ id: 'a', label: 'Noé', points: { q: 0 } }];
  const assignments = Array.from({ length: 8 }, (_, index) => ({
    id: String(index), title: 'Sujet ' + index, educationLevel: 'L1', assessmentDate: '2026-10-10',
    classLabel: index === 7 ? 'B' : 'A', assessmentType: 'TP',
    rubric: { criteria: [{ id: 'q', title: 'Mitose', maxPoints: 7 }] },
  })) as AssignmentCardProfile[];
  const load = vi.fn((id: string) => id === '6' ? notebook : null);
  const result = renderToStaticMarkup(<Gradebook assignments={assignments} activeAssignmentId="6" onSelect={vi.fn()}
    selection={{ year: '2026 – 2027', level: 'L1', group: 'A', category: 'TP', marks: true, offset: 0 }}
    voice={{ load } as unknown as VoiceNotebookPort}
    archivedCorrections={[]} backgroundJobs={[]} currentCopy={null} disabled={false} onCreate={vi.fn()}
    onDuplicate={vi.fn()} onOpen={vi.fn()} onDelete={vi.fn()} onReturn={vi.fn()} onOpenVoiceNotebook={vi.fn()} />);
  expect(load).not.toHaveBeenCalledWith('7');
  expect(result).toContain('1 à 5 sur 7');
  expect(result).toContain('Sujet 6');
  expect(result).not.toContain('Sujet 7');
  expect(result).not.toContain('Sujet 0');
  expect(result).toContain('Noé');
  expect(result).toContain('0,00');
  expect(result).toContain('Voir les notes');
});

it('offers a single rubric action before grading and allows removing the last assignment', () => {
  const profile = { id: '1', title: 'Mitose', rubric: { criteria: [] } } as unknown as AssignmentCardProfile;
  const html = renderToStaticMarkup(<Gradebook assignments={[profile]} activeAssignmentId="1" onSelect={vi.fn()}
    archivedCorrections={[]} backgroundJobs={[]} currentCopy={null} disabled={false} onCreate={vi.fn()}
    onDuplicate={vi.fn()} onOpen={vi.fn()} onDelete={vi.fn()} onReturn={vi.fn()} onOpenVoiceNotebook={vi.fn()} />);
  expect(html).not.toContain('aria-label="Type d’évaluation de Mitose"');
  expect(html).not.toContain('aria-label="Modifier le type d’évaluation"');
  expect(html).toContain('À classer <b>1</b>');
  expect(html).toContain('aria-label="Préparer le barème"');
  expect(html).not.toContain('aria-label="Barème"');
  expect(html).not.toContain('aria-label="Statistiques"');
  const deleteButton = html.match(/<button\b[^>]*aria-label="Supprimer"[^>]*>/)?.[0];
  expect(deleteButton).toBeDefined();
  expect(deleteButton).not.toMatch(/\bdisabled\b/);
});

it('keeps the active rubric visible and blocks navigation during dictation or import', () => {
  const html = renderToStaticMarkup(<NotebookTabs active="rubric" busy
    onEntry={vi.fn()} onStats={vi.fn()} onRubric={vi.fn()} />);
  expect(html).toMatch(/aria-pressed="true"[^>]*>Barème</);
  expect(html).toMatch(/<button[^>]*disabled[^>]*>Saisie des notes</);
  expect(html).toMatch(/<button[^>]*disabled[^>]*>Statistiques</);
});

it('labels the group and assessment type without showing fallback levels or dates as tabs', () => {
  const html = renderToStaticMarkup(<NotebookFrame onReturn={vi.fn()}
    context={{ year: 'Sans date', level: 'Autre', group: 'Bio A', category: 'Contrôle continu' }}>
    <main />
  </NotebookFrame>);
  expect(html).toContain('<dt>Classe ou groupe</dt><dd>Bio A</dd>');
  expect(html).toContain('<dt>Type d’évaluation</dt><dd class="gb-assessment-type">Contrôle continu</dd>');
  expect(html).not.toContain('aria-label="Modifier le type d’évaluation"');
  expect(html).not.toMatch(/Autre|Sans date|<dt>Niveau|<dt>Année/);
});

it('identifies a single-letter class in the same year tab on both pages', () => {
  const context = { year: '2026 – 2027', level: 'L1', group: 'F', category: 'TP' as const };
  const detail = renderToStaticMarkup(<NotebookFrame context={context} onReturn={vi.fn()}><main /></NotebookFrame>);
  expect(detail).toMatch(/class="gb-index".*2026 – 2027.*Classe F.*<\/dl>.*class="gb-meta".*L1/);
  const home = renderToStaticMarkup(<Gradebook activeAssignmentId="a" assignments={[{ id: 'a', educationLevel: 'L1', classLabel: 'F',
    assessmentDate: '2026-10-10', title: 'ADN', assessmentType: 'TP' } as AssignmentCardProfile]}
    selection={{ ...context, marks: false, offset: 0 }} onSelect={vi.fn()} archivedCorrections={[]}
    backgroundJobs={[]} currentCopy={null} disabled={false} onCreate={vi.fn()} onDuplicate={vi.fn()}
    onOpen={vi.fn()} onDelete={vi.fn()} onReturn={vi.fn()} />);
  expect(home).toMatch(/class="gb-index".*2026 – 2027.*value="F".*Classe F<\/option>/);
  expect(home.match(/>L1</g)).toHaveLength(1);
});
