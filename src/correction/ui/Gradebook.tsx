import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Button, DesignSystemSelect, TextInput } from '../../shared/ui/design-system/index.ts';
import { assessmentTypes, groupRows, levels, locationOf, schoolYear, type GradebookSelection } from '../domain/gradebook.ts';
import { notebookQuestions } from '../domain/notebookRoster.ts';
import { gradingProgress, notebookSummary } from '../domain/notebookSummary.ts';
import { validNotebookQuestions } from '../domain/voiceNotebook.ts';
import { readNotebookResults } from '../domain/voiceNotebookResults.ts';
import type { AssignmentHomeProps } from './AssignmentsHome.tsx';
import { GradebookForm } from './GradebookForm.tsx';
import './gradebook.css';

const number = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
const gradeNumber = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function GradeCell({ value, max }: { value: number; max: number }) {
  return <span className="gb-grade"><span>{gradeNumber.format(value)}</span>{' '}<span>/ {number.format(max)}</span></span>;
}

function CorrectionActions({ title, disabled, canDelete, onRubric, onDuplicate, onDelete }: {
  title: string; disabled: boolean; canDelete: boolean;
  onRubric: () => void; onDuplicate: () => void; onDelete: () => void;
}) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const position = () => {
      const menu = panel.current;
      const button = anchor.current?.getBoundingClientRect();
      if (!button || !menu?.matches(':popover-open')) return;
      const { width, height } = menu.getBoundingClientRect();
      const below = button.bottom + 5;
      menu.style.left = Math.max(8, Math.min(button.right - width, document.documentElement.clientWidth - width - 8)) + 'px';
      menu.style.top = (below + height <= window.innerHeight - 8 ? below : Math.max(8, button.top - height - 5)) + 'px';
    };
    if (!open) return;
    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [open]);
  function select(action: () => void) {
    panel.current?.hidePopover();
    action();
  }
  return <span ref={anchor} className="gb-overflow">
    <Button variant="quiet" className="gb-more" disabled={disabled} aria-label={'Autres actions pour ' + title}
      popoverTarget={id}><span aria-hidden="true">•••</span></Button>
    <div ref={panel} id={id} popover="auto" className="gb-overflow-panel"
      onToggle={event => setOpen(event.currentTarget.matches(':popover-open'))}>
      <Button variant="quiet" disabled={disabled} onClick={() => select(onRubric)}>Barème</Button>
      <Button variant="quiet" disabled={disabled} onClick={() => select(onDuplicate)}>Dupliquer sans les copies</Button>
      <Button variant="quiet" disabled={disabled || !canDelete} onClick={() => select(onDelete)}>Supprimer</Button>
    </div>
  </span>;
}

const actions = { rubric: 'Préparer le barème', empty: 'Saisir les notes', entering: 'Reprendre la saisie', complete: 'Voir les notes' };
const filters = { rubric: 'Barème à préparer', empty: 'Notes à saisir', entering: 'Saisie en cours', complete: 'Notes complètes' };
const unique = (values: string[]) => [...new Set(values)];
type Props = AssignmentHomeProps & {
  selection?: GradebookSelection;
  onSelect: (value: GradebookSelection) => void;
};

export function Gradebook({ onToggleGradebook, selection, onSelect, assignments, lastNotebookId, activeAssignmentId, voice,
  onOpenVoiceNotebook, onCreate, onDelete, onDuplicate, onOpen, disabled }: Props) {
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');
  const today = new Date().toLocaleDateString('sv-SE');
  const currentYear = schoolYear(today);
  const all = useMemo(() => assignments.map(profile => ({ profile, ...locationOf(profile) })), [assignments]);
  const initial = all.find(item => item.profile.id === activeAssignmentId) ??
    all.find(item => item.profile.id === lastNotebookId) ?? all[0];
  const years = unique([currentYear, ...all.map(item => item.year)]).sort();
  const year = selection?.year ?? initial?.year ?? currentYear;
  const annual = all.filter(item => item.year === year);
  const bookmarks = unique([...levels, ...annual.map(item => item.level), 'Autre']);
  const level = selection?.level ?? initial?.level ?? levels[0];
  const course = annual.filter(item => item.level === level);
  const groups = unique(course.map(item => item.group));
  const group = selection && groups.includes(selection.group) ? selection.group :
    !selection && initial ? initial.group : groups[0] ?? '';
  const cohort = course.filter(item => item.group === group);
  const categories = unique([...assessmentTypes, ...cohort.map(item => item.category)]);
  const category = selection?.category ?? initial?.category ?? categories[0];
  const marks = selection?.marks ?? false;
  const books = useMemo(() => {
    const result = new Map<string, ReturnType<typeof readNotebookResults> & ReturnType<typeof notebookSummary>>();
    for (const item of all) {
      if (item.year !== year || item.level !== level || item.group !== group || item.category !== category) continue;
      const { profile } = item;
      try {
        const book = voice?.load(profile.id);
        if (book) {
          const results = readNotebookResults(book);
          result.set(profile.id, { ...results, ...notebookSummary(book, results) });
        }
      } catch { /* Opening the correction displays its local recovery message. */ }
    }
    return result;
  }, [all, year, level, group, category, voice]);
  const cards = cohort.filter(item => item.category === category).map(({ profile }) => {
    const book = books.get(profile.id);
    const ready = !!onOpenVoiceNotebook && validNotebookQuestions(notebookQuestions(profile.rubric.criteria));
    const progress = gradingProgress(ready, book);
    return { profile, book, progress, ready };
  }).filter(({ profile, progress }) => (!filter || progress === filter) &&
    profile.title.toLocaleLowerCase('fr').includes(query.trim().toLocaleLowerCase('fr')))
    .reverse().sort((a, b) => (b.profile.assessmentDate ?? '').localeCompare(a.profile.assessmentDate ?? ''));
  const sheet = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(5);
  useEffect(() => {
    if (!sheet.current) return;
    const observer = new ResizeObserver(([entry]) => {
      // Reserve space for the names and a readable header with both actions.
      setColumns(Math.max(1, Math.min(5, Math.floor((entry.contentRect.width - 130) / 180))));
    });
    observer.observe(sheet.current);
    return () => observer.disconnect();
  }, []);
  const size = marks ? columns : 5;
  const offset = Math.min(selection?.offset ?? 0, Math.max(0, cards.length - 1));
  const start = Math.floor(offset / size) * size;
  const visible = cards.slice(start, start + size);
  const cursor = { year, level, group, category, marks, offset };
  function choose(change: Partial<GradebookSelection>) {
    onSelect({ ...cursor, offset: 0, ...change });
  }
  function navigate(change: Partial<GradebookSelection>) {
    const target = { ...cursor, ...change };
    const inYear = all.filter(item => item.year === target.year);
    const nextLevel = change.year && !inYear.some(item => item.level === target.level)
      ? inYear[0]?.level ?? levels[0] : target.level;
    const matches = inYear.filter(item => item.level === nextLevel);
    const nextGroup = matches.some(item => item.group === target.group) ? target.group : matches[0]?.group ?? '';
    const options = matches.filter(item => item.group === nextGroup);
    const nextCategory = options.some(item => item.category === category) ? category : options[0]?.category ?? assessmentTypes[0];
    setQuery(''); setFilter('');
    choose({ ...change, level: nextLevel, group: nextGroup, category: nextCategory });
  }
  function buttons({ profile, ready, progress, book }: typeof cards[number]) {
    const open = () => {
      onSelect(cursor);
      if (ready && onOpenVoiceNotebook) onOpenVoiceNotebook(profile);
      else onOpen(profile, 'rubric');
    };
    return <div className="gb-actions">
      <Button variant="outline" disabled={disabled} onClick={open}>{actions[progress]} <span aria-hidden="true">→</span></Button>
      {(ready || book) && <Button variant="quiet" disabled={disabled} onClick={() => { onSelect(cursor); onOpenVoiceNotebook?.(profile, true); }}>Statistiques</Button>}
    </div>;
  }
  const students = marks ? groupRows(cards.map(({ profile, book }) => ({ id: profile.id, rows: book?.rows ?? [] }))) : [];
  const average = (book: typeof cards[number]['book']) => book?.average == null ? '—' :
    number.format(book.average) + ' / ' + number.format(book.max);
  return <section className="gradebook" aria-label="Carnet de notes">
    <nav className="gb-years" aria-label="Année universitaire">
      {unique([...years, year]).map(value => <button key={value} aria-pressed={year === value}
        onClick={() => navigate({ year: value })}>{value}</button>)}
    </nav>
    <div className="gb-book">
      <nav className="gb-levels" aria-label="Niveau">
        {unique([...bookmarks, level]).map(value => <button key={value} aria-pressed={value === level}
          onClick={() => navigate({ level: value })}>{value}</button>)}
      </nav>
      <div ref={sheet} className="gb-sheet">
        <header className="gb-head">
          <h2>{level === 'Autre' ? 'Mon carnet de notes' : level}</h2>
          <DesignSystemSelect aria-label="Classe ou groupe" value={group} onChange={event => navigate({ group: event.target.value })}>
            {(groups.length ? groups : ['']).map(value => <option key={value} value={value}>{value || 'Sans groupe'}</option>)}
          </DesignSystemSelect>
          <div className="gb-switch">
            <Button variant={marks ? 'quiet' : 'primary'} aria-pressed={!marks} onClick={() => choose({ marks: false, offset })}>Corrections</Button>
            <Button variant={marks ? 'primary' : 'quiet'} aria-pressed={marks} onClick={() => choose({ marks: true, offset })}>Tableau des notes</Button>
          </div>
          <Button disabled={disabled} onClick={() => setCreating(true)}>＋ Nouvelle correction</Button>
        </header>
        <div className="gb-ribbon">
          <nav className="gb-tabs" aria-label="Type d’évaluation">
            {unique([...categories, category]).map(value => <button key={value} aria-pressed={category === value}
              onClick={() => { setQuery(''); setFilter(''); choose({ category: value }); }}>{value} <b>{cohort.filter(item => item.category === value).length}</b></button>)}
          </nav>
          {cards.length > size && <div className="ds-action-group">
            <Button variant="quiet" disabled={!start} aria-label="Page précédente" onClick={() => choose({ offset: start - size })}>←</Button>
            <span role="status">{start + 1}{visible.length > 1 && ' à ' + (start + visible.length)} sur {cards.length}</span>
            <Button variant="quiet" disabled={start + size >= cards.length} aria-label="Page suivante" onClick={() => choose({ offset: start + size })}>→</Button>
          </div>}
        </div>
        <div className="gb-tools">
          <span>Pour dicter les points, ouvrez une copie puis maintenez <kbd>Espace</kbd>.</span>
          <TextInput type="search" aria-label="Rechercher une correction" placeholder="Rechercher…" value={query} onChange={event => { setQuery(event.target.value); choose({}); }} />
          <DesignSystemSelect aria-label="Avancement" value={filter} onChange={event => { setFilter(event.target.value); choose({}); }}>
            <option value="">Tous</option>{Object.entries(filters).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </DesignSystemSelect>
        </div>
        {!visible.length ? <p role="status">{filter || query ? 'Aucune correction ne correspond à ces filtres.' : 'Aucune correction dans cette rubrique.'}</p> :
          <div className="gb-scroll">
            {marks ? <table className="gb-marks" aria-label="Tableau des notes">
              <thead><tr><th>Étudiant</th>{visible.map(card => <th key={card.profile.id}>{card.profile.title}
                {buttons(card)}<small>{card.profile.assessmentDate?.split('-').reverse().join('/')}</small></th>)}</tr></thead>
              <tbody>{students.map(({ label, marks: scores }, index) => <tr key={index}><th scope="row">{label}</th>
                {visible.map(({ profile, book }) => {
                  const value = scores.get(profile.id);
                  return <td key={profile.id}>{value === undefined ? 'N/A' : value === null ? '—' :
                    <GradeCell value={value} max={book?.max ?? 0} />}</td>;
                })}</tr>)}</tbody>
              <tfoot><tr><th>Moyenne</th>{visible.map(({ profile, book }) => <td key={profile.id}>{book?.average == null ? '—' : <GradeCell value={book.average} max={book.max} />}</td>)}</tr></tfoot>
            </table> : <table className="gb-list" aria-label="Corrections">
              <thead><tr>{['Intitulé du devoir', 'Date de l’évaluation', 'Copies corrigées', 'Moyenne', 'Actions'].map(label => <th key={label}>{label}</th>)}</tr></thead>
              <tbody>{visible.map(card => {
                const { profile, book } = card;
                return <tr key={profile.id}>
                  <th scope="row"><Button variant="quiet" disabled={disabled} onClick={() => onOpen(profile)}>{profile.title}</Button></th>
                  <td>{profile.assessmentDate ? <time dateTime={profile.assessmentDate}>{profile.assessmentDate.split('-').reverse().join('/')}</time> : 'Sans date'}</td>
                  <td>{book?.count ? <><span className="assignment-count">{book.completed}/{book.count} {book.count === 1 ? 'copie notée' : 'copies notées'}</span>
                    <progress max={book.count} value={book.completed} aria-label="Copies entièrement notées" /></> : '—'}</td>
                  <td><strong>{average(book)}</strong></td>
                  <td>{buttons(card)}<CorrectionActions title={profile.title} disabled={disabled} canDelete={assignments.length > 1}
                    onRubric={() => { onSelect(cursor); onOpen(profile, 'rubric'); }} onDuplicate={() => onDuplicate(profile)} onDelete={() => onDelete(profile)} /></td>
                </tr>;
              })}</tbody>
            </table>}
          </div>}
        {marks && <p>— Note à saisir　·　N/A Copie absente de la liste　·　Moyennes calculées sur les copies entièrement notées.</p>}
      </div>
    </div>
    {onToggleGradebook && <Button variant="quiet" onClick={onToggleGradebook}>Retour à la liste avancée</Button>}
    {creating && <GradebookForm today={today} selection={cursor} onClose={() => setCreating(false)} onCreate={details => {
      onSelect({ ...locationOf(details), offset: 0, marks: false });
      onCreate(details);
    }} />}
  </section>;
}
