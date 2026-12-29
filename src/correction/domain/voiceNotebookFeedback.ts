/** The model chooses a category. The UI never echoes generated prose or instructions. */
const clarificationMessages = {
  copy_missing: 'La copie n’a pas été identifiée. Sélectionnez-la ou dictez son nom.',
  copy_ambiguous: 'Plusieurs copies correspondent au nom dicté. Sélectionnez la bonne copie.',
  question_missing: 'La question n’a pas été identifiée. Dictez sa lettre de ligne, son numéro ou son intitulé.',
  question_ambiguous: 'Plusieurs questions correspondent. Dictez la lettre de ligne ou le numéro de la question.',
  points_missing: 'Aucun nombre de points n’a été identifié. Dictez la valeur à attribuer.',
  points_ambiguous: 'Le nombre de points est ambigu. Dictez une seule valeur pour la question.',
  no_grade_command: 'Aucune consigne de notation n’a été reconnue. Dictez la question et ses points.',
  other: 'La dictée n’a pas pu être interprétée. Précisez la copie, la question et les points.',
} as const;

export const notebookClarificationCodes = Object.keys(clarificationMessages) as Array<keyof typeof clarificationMessages>;

export class NotebookDictationError extends Error {}

export function notebookClarificationError(reason: unknown): NotebookDictationError {
  const hint = typeof reason === 'string' && Object.hasOwn(clarificationMessages, reason)
    ? clarificationMessages[reason as keyof typeof clarificationMessages]
    : clarificationMessages.other;
  return new NotebookDictationError(`Aucun point modifié. ${hint}`);
}
