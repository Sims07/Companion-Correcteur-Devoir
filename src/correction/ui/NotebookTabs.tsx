import { useId, useState, type ReactNode } from 'react';
import { notebookGroupLabel } from './notebookGroup.ts';
import { assessmentTypes, type AssessmentType, type locationOf } from '../domain/gradebook.ts';
import { Button, DesignSystemSelect, Dialog, Field } from '../../shared/ui/design-system/index.ts';

export function NotebookFrame({ context, onReturn, actions, onChangeCategory, children }: {
  context?: ReturnType<typeof locationOf>;
  onReturn: () => void;
  actions?: ReactNode;
  onChangeCategory?: (value: AssessmentType | undefined) => boolean;
  children: ReactNode;
}) {
  const formId = useId();
  const [categoryDraft, setCategoryDraft] = useState<string | null>(null);
  const [saveError, setSaveError] = useState(false);
  const closeCategory = () => setCategoryDraft(null);

  return <div className="gb-open">
    <div className="gb-notebook-heading">
    <nav className="gb-context" aria-label="Fil d’Ariane">
      <Button variant="quiet" onClick={onReturn}><span aria-hidden="true">←</span> Mon carnet de notes</Button>
      {context && <div className="gb-detail-row">
        {(context.year !== 'Sans date' || context.group) && <dl className="gb-index">
          {context.year !== 'Sans date' && <div><dt>Année</dt><dd>{context.year}</dd></div>}
          {context.group && <div><dt>Classe ou groupe</dt><dd>{notebookGroupLabel(context.group)}</dd></div>}
        </dl>}
        <dl className="gb-meta">
          {context.level !== 'Autre' && <div><dt>Niveau</dt><dd>{context.level}</dd></div>}
          <div><dt>Type d’évaluation</dt><dd className="gb-assessment-type">
            {context.category}
            {onChangeCategory && <Button variant="quiet" title="Modifier le type d’évaluation"
              aria-label="Modifier le type d’évaluation" onClick={() => { setSaveError(false); setCategoryDraft(context.category); }}>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
                strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m14 6 4 4M4 20l5-.9L20 8l-4-4L5 15z" />
              </svg>
            </Button>}
          </dd></div>
        </dl>
      </div>}
    </nav>
    {actions}
    </div>
    {children}
    {categoryDraft !== null && context && onChangeCategory && <Dialog title="Modifier le type d’évaluation" onClose={closeCategory}
      actions={<><Button variant="secondary" onClick={closeCategory}>Annuler</Button>
        <Button type="submit" form={formId} disabled={categoryDraft === context.category}>Enregistrer</Button></>}>
      <form id={formId} onSubmit={event => {
        event.preventDefault();
        if (categoryDraft === context.category) return;
        const saved = onChangeCategory(assessmentTypes.find(type => type === categoryDraft));
        if (saved) closeCategory();
        else setSaveError(true);
      }}>
        <Field label="Type d’évaluation" htmlFor={formId + '-type'}
          error={saveError ? 'Impossible d’enregistrer le classement. Vérifiez le stockage local puis réessayez.' : undefined}>
          <DesignSystemSelect id={formId + '-type'} value={categoryDraft}
            onChange={event => { setSaveError(false); setCategoryDraft(event.target.value); }}>
            {[...assessmentTypes, 'À classer'].map(type => <option key={type}>{type}</option>)}
          </DesignSystemSelect>
        </Field>
      </form>
    </Dialog>}
  </div>;
}

export function NotebookTabs({ active, onCopies, onEntry, onStats, onRubric, busy }: {
  active: 'entry' | 'stats' | 'rubric' | 'copies';
  onCopies?: () => void;
  onEntry?: () => void;
  onStats?: () => void;
  onRubric?: () => void;
  busy?: boolean;
}) {
  const tabs = [
    { id: 'entry', label: 'Saisie des notes', action: onEntry },
    { id: 'copies', label: 'Correction IA', action: onCopies },
    { id: 'stats', label: 'Statistiques', action: onStats },
    { id: 'rubric', label: 'Barème', action: onRubric },
  ];
  return <nav className="gb-sections" aria-label="Rubriques du devoir">
    {tabs.map(({ id, label, action }) => <Button key={id} variant={active === id ? 'primary' : 'quiet'}
      aria-pressed={active === id} disabled={!action || (busy && active !== id)} onClick={action}>{label}</Button>)}
  </nav>;
}

/** Intake, queue and individual review share the correction tab. */
export function NotebookCopyFrame({ active, activeTab = 'copies', context, actions, title, onReturn, onEntry, onStats, onRubric, onCopies,
  onSettings, busy, children }: {
  active: boolean;
  activeTab?: 'copies' | 'rubric';
  onCopies?: () => void;
  context?: ReturnType<typeof locationOf>;
  actions?: ReactNode;
  title: string;
  onReturn: () => void;
  onEntry: () => void;
  onStats: () => void;
  onRubric: () => void;
  onSettings: () => void;
  busy: boolean;
  children: ReactNode;
}) {
  if (!active) return <>{children}</>;
  return <NotebookFrame context={context} onReturn={onReturn} actions={actions}>
    <section className="voice-notebook" aria-label={title}>
      <NotebookTabs active={activeTab} onCopies={busy ? undefined : onCopies ?? (() => document.getElementById('copy-overview-title')?.scrollIntoView())} onEntry={busy ? undefined : onEntry} onStats={onStats} onRubric={onRubric} busy={busy} />
      <div className="voice-notebook-navigation">
        <div className="gb-title"><h2>{title}</h2></div>
        <div className="ds-action-group">
          {onCopies && <Button variant="quiet" disabled={busy} onClick={onCopies}>Retour aux copies</Button>}
          <Button variant="quiet" disabled={busy} onClick={onSettings}>Réglages IA</Button>
          <Button variant="outline" disabled={busy} onClick={onEntry}>Retour à la saisie des notes</Button>
        </div>
      </div>
      {children}
    </section>
  </NotebookFrame>;
}
