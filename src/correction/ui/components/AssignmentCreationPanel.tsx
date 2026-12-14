import { CopyActionIcon } from './CopyActionIcon.tsx';
import { useState, type FormEvent } from 'react';
import { Button, Field, TextArea, TextInput } from '../../../shared/ui/design-system/index.ts';
import { DesignSystemSelect } from '../../../shared/ui/components/DesignSystemSelect.tsx';
import type { AssignmentKind } from '../../domain/assignmentKind.ts';

export interface NewAssignmentDetails {
  assessmentType?: import("../../domain/gradebook.ts").AssessmentType;
  title: string;
  description: string;
  educationLevel: string;
  classLabel: string;
  assessmentDate: string;
  kind?: AssignmentKind;
}

interface Props {
  advanced?: boolean;
  onCreate: (details: NewAssignmentDetails) => void;
  onCancel: () => void;
}

export function AssignmentCreationPanel({ advanced = false, onCreate, onCancel }: Props) {
  const [title, setTitle] = useState('');
  const [classLabel, setClassLabel] = useState('');
  const [assessmentDate, setAssessmentDate] = useState('');
  const [description, setDescription] = useState('');
  const [educationLevel, setEducationLevel] = useState('');
  const [kind, setKind] = useState<AssignmentKind>('standard');
  const [attempted, setAttempted] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAttempted(true);
    if (!title.trim()) return;
    onCreate({ title: title.trim(), classLabel: classLabel.trim(), assessmentDate,
      description: advanced ? description.trim() : '', educationLevel: advanced ? educationLevel : '', kind: advanced ? kind : 'standard' });
  }

  return <section className="assignment-creation-panel panel" aria-labelledby="assignment-creation-heading">
    <div className="assignment-creation-heading">
      <div><p className="eyebrow">NOUVEAU DEVOIR</p><h3 id="assignment-creation-heading">Préparer une évaluation</h3><p>Donnez un nom au devoir, puis préparez son barème.</p></div>
    </div>
    <form onSubmit={submit} className="assignment-creation-form" noValidate>
      <Field label="Nom du devoir" htmlFor="new-assignment-title" required error={attempted && !title.trim() ? 'Donnez un nom à ce devoir.' : undefined}>
        <TextInput id="new-assignment-title" autoFocus value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Ex. Partiel de biologie cellulaire" />
      </Field>
      <div className="assignment-creation-metadata">
        <Field label="Classe" htmlFor="new-assignment-class">
          <TextInput id="new-assignment-class" value={classLabel} maxLength={100} onChange={(event) => setClassLabel(event.target.value)} placeholder="Ex. L2 Biologie" />
        </Field>
        <Field label="Date du devoir" htmlFor="new-assignment-date">
          <TextInput id="new-assignment-date" type="date" value={assessmentDate} onChange={(event) => setAssessmentDate(event.target.value)} />
        </Field>
      </div>
      {advanced && <details className="assignment-creation-options">
        <summary>Options du devoir</summary>
      <Field label="Type de devoir" htmlFor="new-assignment-kind">
        <DesignSystemSelect id="new-assignment-kind" value={kind} onChange={(event) => setKind(event.target.value as AssignmentKind)}>
          <option value="standard">Devoir classique · réponses rédigées</option>
          <option value="scientific-diagram">Schéma scientifique · correction directe de l’image</option>
        </DesignSystemSelect>
      </Field>
      {kind === 'scientific-diagram' && <p className="hint" role="status">
        Barème initial : 15 attendus graphiques, 8 points. Le devoir retrouvera la même liste de copies, le même suivi et les mêmes archives que les autres devoirs.
      </p>}
      <Field label="Niveau" htmlFor="new-assignment-level" hint="Facultatif : aide à calibrer le vocabulaire attendu.">
        <DesignSystemSelect id="new-assignment-level" value={educationLevel} onChange={(event) => setEducationLevel(event.target.value)}>
          <option value="">Choisir un niveau</option>
          <option value="Lycée — Seconde">Lycée — Seconde</option>
          <option value="Lycée — Première">Lycée — Première</option>
          <option value="Lycée — Terminale">Lycée — Terminale</option>
          <option value="Université — Licence 1">Université — Licence 1</option>
          <option value="Université — Licence 2">Université — Licence 2</option>
          <option value="Université — Licence 3">Université — Licence 3</option>
          <option value="Université — Master 1">Université — Master 1</option>
          <option value="Université — Master 2">Université — Master 2</option>
          <option value="Université — Doctorat">Université — Doctorat</option>
          <option value="Autre">Autre</option>
        </DesignSystemSelect>
      </Field>
      <Field label="Objectif pédagogique" htmlFor="new-assignment-description" hint="Facultatif : précisez ce que les étudiants doivent démontrer.">
        <TextArea id="new-assignment-description" rows={3} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Ex. Identifier les phases de la mitose et argumenter les mécanismes." />
      </Field>
      </details>}
      <div className="assignment-creation-actions">
        <Button variant="secondary" onClick={onCancel}><CopyActionIcon name="close" />Annuler</Button>
        <Button type="submit">{advanced && kind === 'scientific-diagram' ? 'Créer le devoir de schéma →' : 'Préparer le barème →'}</Button>
      </div>
    </form>
  </section>;
}
