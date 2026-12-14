import type { ReactNode } from 'react';
import type { locationOf } from '../domain/gradebook.ts';
import { Button } from '../../shared/ui/design-system/index.ts';

export function NotebookFrame({ context, onReturn, actions, children }: {
  context?: ReturnType<typeof locationOf>;
  onReturn: () => void;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return <div className="gb-open">
    <div className="gb-notebook-heading">
    <nav className="gb-context" aria-label="Fil d’Ariane">
      <Button variant="quiet" onClick={onReturn}><span aria-hidden="true">←</span> Mon carnet de notes</Button>
      {context && <>
        <span>{context.year}</span>
        <span>{[context.level, context.group].filter(Boolean).join(' · ')}</span>
        <span>{context.category}</span>
      </>}
    </nav>
    {actions}
    </div>
    {children}
  </div>;
}

export function NotebookTabs({ active, onEntry, onStats, onRubric, busy }: {
  active: 'entry' | 'stats' | 'rubric';
  onEntry?: () => void;
  onStats?: () => void;
  onRubric?: () => void;
  busy?: boolean;
}) {
  const tabs = [
    { id: 'entry', label: 'Saisie des notes', action: onEntry },
    { id: 'stats', label: 'Statistiques', action: onStats },
    { id: 'rubric', label: 'Barème', action: onRubric },
  ];
  return <nav className="gb-sections" aria-label="Rubriques du devoir">
    {tabs.map(({ id, label, action }) => <Button key={id} variant={active === id ? 'primary' : 'quiet'}
      aria-pressed={active === id} disabled={!action || (busy && active !== id)} onClick={action}>{label}</Button>)}
  </nav>;
}
