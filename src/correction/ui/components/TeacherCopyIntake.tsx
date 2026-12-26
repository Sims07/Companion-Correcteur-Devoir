import { useState, type ReactNode } from 'react';
import type { ImageInput } from '../../ports/aiProvider.ts';
import { CopyPageViewer } from './CopyPageViewer.tsx';
import { CopyActionIcon } from './CopyActionIcon.tsx';
import { FilePicker } from '../../../shared/ui/components/FilePicker.tsx';
import { Button, Field, StatusNotice, TextInput } from '../../../shared/ui/design-system/index.ts';
import './TeacherCopyIntake.css';

type Props = {
  grouping: 'each-file' | 'group-files';
  onGroupingChange: (grouping: 'each-file' | 'group-files') => void;
  studentLabel: string;
  onStudentLabelChange: (label: string) => void;
  hasTeacherAnnotations: boolean;
  onTeacherAnnotationsChange: (enabled: boolean) => void;
  subject?: {
    mode: 'integrated' | 'separate';
    onChange: (mode: 'integrated' | 'separate') => void;
    ready: boolean;
    label?: string;
    pages?: ImageInput[];
  };
  onImport: (files: File[], start: boolean, subjectFiles?: File[]) => Promise<boolean>;
  canStart: boolean;
  onClose: () => void;
  onOpenDetailedCopy?: () => void;
  busy: boolean;
  rubricReady: boolean;
  phoneBusy?: boolean;
  renderPhoneImport?: (disabled: boolean, subjectFiles: File[]) => ReactNode;
};

/** One teacher entry point for importing one copy or a whole set. */
export function TeacherCopyIntake({
  grouping, onGroupingChange, studentLabel, onStudentLabelChange,
  hasTeacherAnnotations, onTeacherAnnotationsChange, onImport, canStart,
  onClose, onOpenDetailedCopy, busy, rubricReady, subject, phoneBusy, renderPhoneImport,
}: Props) {
  const [files, setFiles] = useState<File[]>([]);
  const [preview, setPreview] = useState<number | null>(null);
  const [subjectFiles, setSubjectFiles] = useState<File[]>([]);
  const separate = subject?.mode === 'separate';
  const missingSubject = separate && !subject.ready && !subjectFiles.length;
  const [pickerVersion, setPickerVersion] = useState(0);
  const copies = grouping === 'group-files' ? 1 : files.length;
  function moveFile(index: number, direction: -1 | 1) {
    setFiles(current => {
      const next = index + direction;
      if (next < 0 || next >= current.length) return current;
      const reordered = [...current];
      [reordered[next], reordered[index]] = [reordered[index], reordered[next]];
      return reordered;
    });
  }
  async function submit(start: boolean) {
    if (busy || missingSubject || !files.length || (start && !canStart)) return;
    if (await onImport(files, start, separate && subjectFiles.length ? subjectFiles : undefined)) {
      setSubjectFiles([]);
      setFiles([]);
      setPickerVersion(value => value + 1);
    }
  }
  return <section id="teacher-copy-intake" className="teacher-copy-intake panel" aria-labelledby="teacher-copy-intake-title">
    <header className="teacher-copy-intake-header">
      <div><h3 id="teacher-copy-intake-title">Ajouter des copies</h3><p>Choisissez comment regrouper vos fichiers : une copie peut contenir plusieurs pages.</p></div>
      <Button variant="secondary" onClick={onClose}><CopyActionIcon name="close" />Fermer</Button>
    </header>
    <div className="intake-layout">
      <div>
        {subject && rubricReady && <>
          <fieldset className="teacher-copy-intake-grouping" disabled={busy}>
            <legend>Où se trouvent les questions ?</legend>
            <label className={!separate ? 'is-selected' : ''}>
              <input type="radio" name="intake-subject" checked={!separate} onChange={() => subject.onChange('integrated')} />
              <span><strong>Questions intégrées à la copie</strong><small>Les réponses et les questions sont dans le même document.</small></span>
            </label>
            <label className={separate ? 'is-selected' : ''}>
              <input type="radio" name="intake-subject" checked={separate} onChange={() => subject.onChange('separate')} />
              <span><strong>Sujet fourni séparément</strong><small>Un seul sujet pour toutes les copies du devoir, y compris les ajouts ultérieurs.</small></span>
            </label>
          </fieldset>
          {separate && <>
            <FilePicker id="teacher-copy-intake-subject" accept="image/jpeg,image/png,image/webp,application/pdf,.pdf"
              title="Sujet de référence" description="Importez le PDF ou les photos du sujet une seule fois."
              actionLabel={subjectFiles.length || subject.ready ? 'Remplacer le sujet' : 'Importer le sujet'}
              multiple compact displaySelectedFiles={false} disabled={busy}
              onFilesSelected={selected => setSubjectFiles(Array.from(selected ?? []))} />
            {subject.ready && !subjectFiles.length && !!subject.pages?.length && <div>
              <Button variant="outline" onClick={() => setPreview(0)}>Voir le sujet</Button>
              {preview !== null && <CopyPageViewer pages={subject.pages} pageIndex={preview}
                copyLabel="Sujet de référence" onPageChange={setPreview} onClose={() => setPreview(null)} />}
            </div>}
            {missingSubject ? <StatusNotice tone="warning">Importez le sujet avant d’ajouter les copies.</StatusNotice>
              : <p role="status" className="teacher-copy-intake-footer">
                {subjectFiles.length ? 'Sujet sélectionné · ' + subjectFiles.map(file => file.name).join(', ')
                  : 'Sujet déjà disponible' + (subject.label ? ' · ' + subject.label : '')}
              </p>}
          </>}
        </>}
        <fieldset className="teacher-copy-intake-grouping">
          <legend>Comment sont organisés vos fichiers ?</legend>
          <label className={grouping === 'each-file' ? 'is-selected' : ''}>
            <input type="radio" name="teacher-copy-grouping" checked={grouping === 'each-file'} onChange={() => onGroupingChange('each-file')} />
            <span><strong>Un fichier par copie</strong><small>Plusieurs PDF ou photos, chacun pour un étudiant. Les pages d’un PDF restent ensemble.</small></span>
          </label>
          <label className={grouping === 'group-files' ? 'is-selected' : ''}>
            <input type="radio" name="teacher-copy-grouping" checked={grouping === 'group-files'} onChange={() => onGroupingChange('group-files')} />
            <span><strong>Plusieurs fichiers pour une copie</strong><small>Regrouper toutes les photos ou pages sélectionnées pour un seul étudiant.</small></span>
          </label>
        </fieldset>
        {(grouping === 'group-files') && <Field label="Nom de l’étudiant (facultatif)" htmlFor="teacher-intake-student-name">
          <TextInput id="teacher-intake-student-name" value={studentLabel} onChange={(event) => onStudentLabelChange(event.target.value)} placeholder="À laisser vide si le nom est sur la copie" />
        </Field>}
        <details className="teacher-copy-intake-advanced">
          <summary>Options pour les copies annotées</summary>
          <label><input type="checkbox" checked={hasTeacherAnnotations} onChange={(event) => onTeacherAnnotationsChange(event.target.checked)} />Ces copies contiennent des annotations du professeur</label>
        </details>
      </div>
      <div>
        {!rubricReady ? <StatusNotice tone="warning">Complétez le barème avant d’ajouter les copies.</StatusNotice> : <FilePicker
          key={pickerVersion}
          id="teacher-copy-intake-files"
          accept="image/jpeg,image/png,image/webp,application/pdf,.pdf"
          multiple
          displaySelectedFiles={grouping !== 'group-files'}
          disabled={busy || phoneBusy}
          onFilesSelected={selected => setFiles(selected ? Array.from(selected) : [])}
          title={grouping === 'group-files' ? 'Choisir les pages de cette copie' : 'Choisir les copies'}
          description={grouping === 'group-files' ? 'Les fichiers sélectionnés formeront une seule copie.' : 'Chaque fichier est une copie. Les PDF multipages restent regroupés.'}
          actionLabel={files.length ? 'Modifier la sélection' : grouping === 'group-files' ? 'Choisir les pages' : 'Ajouter des copies'}
        />}
        {rubricReady && (files.length === 0 || phoneBusy) && renderPhoneImport?.(busy || missingSubject || files.length > 0, separate ? subjectFiles : [])}
        {rubricReady && files.length > 0 && <div>
          <p className="teacher-copy-intake-footer" role="status">{files.length} fichier{files.length > 1 ? 's' : ''} → {copies} copie{copies > 1 ? 's' : ''}</p>
          {grouping === 'group-files' && <ol className="teacher-copy-intake-order" aria-label="Ordre des fichiers de la copie">
            {files.map((file, index) => <li key={file.name + file.lastModified + index}>
              <span>{index + 1}. {file.name}</span>
              {files.length > 1 && <div>
                <Button type="button" variant="secondary" disabled={busy || index === 0}
                  aria-label={`Remonter ${file.name}`} onClick={() => moveFile(index, -1)}>↑</Button>
                <Button type="button" variant="secondary" disabled={busy || index === files.length - 1}
                  aria-label={`Descendre ${file.name}`} onClick={() => moveFile(index, 1)}>↓</Button>
              </div>}
            </li>)}
          </ol>}
          <p className="teacher-copy-intake-footer">Pour vérifier l’ordre et l’orientation des pages d’abord, ajoutez les copies sans lancer l’IA.</p>
          <div className="teacher-copy-intake-actions">
            <Button type="button" variant="secondary" disabled={busy || phoneBusy || missingSubject} onClick={() => { void submit(false); }}>Ajouter sans corriger</Button>
            <Button type="button" disabled={busy || phoneBusy || missingSubject || !canStart} onClick={() => { void submit(true); }}>{busy ? 'Ajout en cours…' : 'Ajouter et corriger'}</Button>
          </div>
          {!canStart && <p className="teacher-copy-intake-footer">Configurez l’IA pour lancer la correction.</p>}
        </div>}
      </div>
    </div>
    {onOpenDetailedCopy && <button type="button" className="text-button teacher-copy-intake-detailed" onClick={onOpenDetailedCopy}><CopyActionIcon name="edit" />Préparer manuellement une copie et ses pages</button>}
  </section>;
}
