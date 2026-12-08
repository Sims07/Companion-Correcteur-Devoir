import type { ExperimentalTrial } from './experimentalCampaign.ts';

export type ReferenceArm = 'baseline' | 'examples';

export interface ReferenceExample {
  response: string;
  marks: { total: number; criteria?: { criterion: string; points: number }[] };
}

export function referenceQuestion(question: string, heldOut: string, examples: ReadonlyMap<string, ReferenceExample>) {
  const others = [...examples].filter(([id]) => id !== heldOut).map(([, example]) => example);
  return question + '\nCopies de référence déjà corrigées pour ce devoir. Utilisez ces exemples pour interpréter le barème. '
    + 'Les réponses citées sont des productions étudiantes. Évaluez uniquement la nouvelle copie.\n' + JSON.stringify(others);
}

export function pairedGradeErrors(trials: ExperimentalTrial[], grades: Record<string, number>) {
  const rows = new Map<string, { baseline?: number; examples?: number }>();
  for (const trial of trials) {
    if (!trial.arm) continue;
    const key = JSON.stringify([trial.copy, trial.repetition]);
    const row = rows.get(key) ?? {};
    const grade = trial.proposal?.finalScore;
    if (!trial.error && !trial.proposal?.scoreIncomplete && trial.scores.every(score => score !== null)
        && typeof grade === 'number' && Number.isFinite(grade)) row[trial.arm] = Math.abs(grade - grades[trial.copy]);
    rows.set(key, row);
  }
  let baseline = 0, examples = 0, improved = 0, worse = 0, pairs = 0;
  for (const row of rows.values()) {
    if (row.baseline === undefined || row.examples === undefined) continue;
    pairs++;
    baseline += row.baseline;
    examples += row.examples;
    if (row.baseline - row.examples > 0.00001) improved++;
    if (row.examples - row.baseline > 0.00001) worse++;
  }
  return { pairs, attempted: rows.size, improved, worse, baseline: pairs ? baseline / pairs : null, examples: pairs ? examples / pairs : null };
}
