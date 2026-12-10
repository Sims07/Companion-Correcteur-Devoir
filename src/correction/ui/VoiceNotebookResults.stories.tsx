import type { Meta, StoryObj } from '@storybook/react';
import { addNotebookCopy, applyNotebookCommands, createNotebook } from '../domain/voiceNotebook.ts';
import { withNotebookProgress } from '../domain/voiceNotebookResults.ts';
import { VoiceNotebookResults } from './VoiceNotebookResults.tsx';
import './voiceNotebook.css';

let notebook = createNotebook('devoir-fictif', [
  { id: 'a', label: 'Démarche', maxPoints: 10 },
  { id: 'b', label: 'Justification', maxPoints: 10 },
]);
for (const [id, label, points] of [['a', 'Alix', 7], ['b', 'Camille', 8], ['c', 'Mia', 6], ['d', 'Noah', null]] as const) {
  notebook = addNotebookCopy(notebook, id, label);
  if (points !== null) {
    notebook = withNotebookProgress(notebook, applyNotebookCommands(notebook, {
      needsClarification: false,
      commands: ['a', 'b'].map(questionId => ({ type: 'score', copyId: id, questionId, points })),
    }));
  }
}
function ResultatsFictifs() {
  return <div className="voice-notebook"><VoiceNotebookResults notebook={notebook} title="Schéma de mitose · 4e" /></div>;
}
const meta = { title: 'Parcours enseignant/Résultats du devoir', component: ResultatsFictifs } satisfies Meta<typeof ResultatsFictifs>;
export default meta;
export const EnCoursDeCorrection: StoryObj<typeof meta> = {};
