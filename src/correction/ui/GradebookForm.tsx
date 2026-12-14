import { useEffect, useRef, useState } from 'react';
import { Button, DesignSystemSelect, Dialog, Field, TextInput } from '../../shared/ui/design-system/index.ts';
import { assessmentTypes, levels, type GradebookSelection } from '../domain/gradebook.ts';
import type { NewAssignmentDetails } from './components/AssignmentCreationPanel.tsx';

export function GradebookForm({ selection, today, onCreate, onClose }: {
  selection: GradebookSelection;
  today: string;
  onCreate: (details: NewAssignmentDetails) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState('');
  const [attempted, setAttempted] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);
  const [year] = selection.year.split(' – ');
  const preferred = Number(year) + (today.slice(5, 7) < '09' ? 1 : 0);
  const date = preferred ? preferred + today.slice(4) : today;
  return <Dialog title="Nouvelle correction" className="gradebook-dialog" onClose={onClose}>
    <form className="gb-form" onSubmit={event => {
      event.preventDefault();
      setAttempted(true);
      if (!title.trim()) return;
      const fields = new FormData(event.currentTarget);
      onCreate({
        title: title.trim(), description: '', kind: 'standard',
        assessmentType: assessmentTypes.find(value => value === fields.get('category')),
        educationLevel: String(fields.get('level')), classLabel: String(fields.get('group')).trim(),
        assessmentDate: String(fields.get('date')),
      });
    }}>
      <Field label="Type d’évaluation" htmlFor="gb-type">
        <DesignSystemSelect name="category" id="gb-type" defaultValue={selection.category}>
          {assessmentTypes.map(value => <option key={value}>{value}</option>)}
        </DesignSystemSelect>
      </Field>
      <Field label="Intitulé du devoir" htmlFor="gb-title" error={attempted && !title.trim() ? 'Donnez un nom à ce devoir.' : undefined}>
        <TextInput id="gb-title" ref={input} value={title} onChange={event => setTitle(event.target.value)} />
      </Field>
      <Field label="Date de l’évaluation" htmlFor="gb-date">
        <TextInput type="date" name="date" id="gb-date" defaultValue={date} />
      </Field>
      <Field label="Niveau" htmlFor="gb-level">
        <DesignSystemSelect id="gb-level" name="level" defaultValue={selection.level}>
          {[...new Set([...levels, 'Autre', selection.level])].map(value => <option key={value}>{value}</option>)}
        </DesignSystemSelect>
      </Field>
      <Field label="Classe ou groupe" htmlFor="gb-group">
        <TextInput name="group" id="gb-group" defaultValue={selection.group} maxLength={100} placeholder="Ex. Biologie · Groupe A" />
      </Field>
      <div className="ds-action-group"><Button variant="secondary" onClick={onClose}>Annuler</Button>
        <Button type="submit">Créer la correction</Button></div>
    </form>
  </Dialog>;
}
