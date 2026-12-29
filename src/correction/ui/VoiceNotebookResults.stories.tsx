import type { Meta, StoryObj } from '@storybook/react';
import { addNotebookCopy, applyNotebookCommands, createNotebook, reweightNotebook } from '../domain/voiceNotebook.ts';
import { recordScaleJustification } from '../domain/scaleJustification.ts';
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
function ResultatsFictifs({ adjusted = false }: { adjusted?: boolean }) {
  return <div className="voice-notebook"><VoiceNotebookResults notebook={adjusted ? recordScaleJustification(notebook,reweightNotebook(notebook,new Map([['a',8],['b',12]])),'2026-12-29T10:00:00Z') : notebook} title="Schéma de mitose · 4e" onReweight={adjusted ? () => {} : undefined} scalePdf={adjusted ? async () => { throw new Error("Export disponible dans l’application."); } : undefined} /></div>;
}
const meta = { title: 'Parcours enseignant/Résultats du devoir', component: ResultatsFictifs } satisfies Meta<typeof ResultatsFictifs>;
export default meta;
export const EnCoursDeCorrection: StoryObj<typeof meta> = {};

export const AprèsAjustement: StoryObj<typeof meta> = { args: { adjusted: true } };
