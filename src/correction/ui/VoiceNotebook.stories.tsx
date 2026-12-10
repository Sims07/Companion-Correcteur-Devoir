import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import { addNotebookCopy, applyNotebookCommands, createNotebook, selectNotebookCopy } from '../domain/voiceNotebook.ts';
import { withNotebookProgress } from '../domain/voiceNotebookResults.ts';
import type { VoiceNotebookPort } from '../ports/voiceNotebook.ts';
import { VoiceNotebook } from './VoiceNotebook.tsx';

const devoir = {
  id: 'scenario-fictif',
  title: 'Schéma de mitose · 4e',
  questions: [
    { id: 'titre', label: 'Titre du schéma', maxPoints: 2 },
    { id: 'legendes', label: 'Légendes et précision', maxPoints: 4 },
    { id: 'organisation', label: 'Organisation générale', maxPoints: 4 },
  ],
};

function CarnetFictif() {
  const [voice] = useState<VoiceNotebookPort>(() => {
    let saved = createNotebook(devoir.id, devoir.questions);
    for (const [id, label, points] of [
      ['a', 'Alix Bernard', [2, 3.5, 3]],
      ['b', 'Mia Garcia', [2, 2, 3]],
      ['c', 'Camille Laurent', [1, 2, 3]],
      ['d', 'Noah Martin', [2, 4, 2.5]],
      ['e', 'Lou Petit', [1, 2]],
    ] as const) {
      saved = addNotebookCopy(saved, id, label);
      saved = withNotebookProgress(saved, applyNotebookCommands(saved, {
        needsClarification: false,
        commands: points.map((point, index) => ({
          type: 'score', copyId: id, questionId: devoir.questions[index].id, points: point,
        })),
      }));
    }
    saved = selectNotebookCopy(saved, 'c');
    return {
      load: () => saved,
      save: next => { saved = next; },
      remove: () => { saved = createNotebook(devoir.id, devoir.questions); },
      listModels: async () => ['démo'],
      transcribe: async () => '1,75 point pour la question 1',
      interpret: async notebook => ({
        needsClarification: false,
        commands: [{ type: 'score', copyId: notebook.activeCopyId, questionId: 'titre', points: 1.75 }],
      }),
    };
  });

  return <VoiceNotebook assignment={devoir} visible voice={voice}
    onReturn={() => undefined} onOpenSettings={() => undefined}
    settings={{ relay: '', relayToken: '', connection: { endpoint: 'https://demo.invalid', model: 'démo', token: '' } }} />;
}

const meta = {
  title: 'Parcours enseignant/Carnet de correction',
  component: CarnetFictif,
  parameters: {
    docs: { description: { component: 'Carnet réel, données fictives et échanges simulés. Pour voir la validation, ouvrez la saisie clavier, saisissez une consigne et interprétez-la.' } },
  },
} satisfies Meta<typeof CarnetFictif>;
export default meta;
export const DicteeEtValidation: StoryObj<typeof meta> = {};
