import type { Meta, StoryObj } from '@storybook/react';
import { useState } from 'react';
import { SimpleRubricPanel } from './SimpleRubricPanel.tsx';
import type { RubricCriterion } from '../../domain/rubric.ts';
import { validNotebookQuestions } from '../../domain/voiceNotebook.ts';

const sample: RubricCriterion[] = [
  { id: 'observer', title: 'Observer le schéma', description: '', maxPoints: 4 },
  { id: 'legendes', title: 'Placer les légendes', description: '', maxPoints: 4 },
  { id: 'expliquer', title: 'Expliquer le résultat', description: '', maxPoints: 6 },
  { id: 'justifier', title: 'Justifier la réponse', description: '', maxPoints: 6 },
];

const meta = { title: 'Parcours enseignant/Barème simple', component: Preview } satisfies Meta<typeof Preview>;
export default meta;
type Story = StoryObj<typeof meta>;

function Preview() {
  const [criteria, setCriteria] = useState(sample);
  const [opened, setOpened] = useState(false);
  return <>
    <SimpleRubricPanel criteria={criteria} disabled={false} locked={false}
      canOpenNotebook={validNotebookQuestions(criteria.map(({ id, title, maxPoints }) => ({ id, label: title, maxPoints })))}
      importer={<details><summary>Importer un barème depuis un document</summary><p>Le fichier préremplit les questions et les points.</p></details>}
      onAdd={() => setCriteria(items => [...items, { id: crypto.randomUUID(), title: '', description: '', maxPoints: 1 }])}
      onEdit={(id, patch) => setCriteria(items => items.map(item => item.id === id ? { ...item, ...patch } : item))}
      onRemove={id => setCriteria(items => items.filter(item => item.id !== id))}
      onOpenNotebook={() => setOpened(true)} />
    {opened && <p role="status">Le carnet reprend les questions de ce barème.</p>}
  </>;
}

export const QuestionsEtPoints: Story = { render: () => <Preview /> };
