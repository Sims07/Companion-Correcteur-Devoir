import { Button } from '../../shared/ui/design-system/index.ts';

export function NotebookTabs({ results, onEntry, onStats, onRubric, busy }: {
  results: boolean;
  onEntry?: () => void;
  onStats?: () => void;
  onRubric?: () => void;
  busy?: boolean;
}) {
  return <nav className="gb-sections" aria-label="Rubriques du devoir">
    <Button variant={results ? 'quiet' : 'primary'} aria-pressed={!results} onClick={onEntry}>Saisie des notes</Button>
    <Button variant={results ? 'primary' : 'quiet'} aria-pressed={results} disabled={busy || !onStats}
      onClick={onStats}>Statistiques</Button>
    {onRubric && <Button variant="quiet" disabled={busy} onClick={onRubric}>Barème</Button>}
  </nav>;
}
