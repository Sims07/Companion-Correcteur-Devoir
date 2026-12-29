import type { DiagramFact } from '../../domain/diagramFacts.ts';

export function DiagramFactsEditor({ label, facts, onChange }: {
  label: string;
  facts?: DiagramFact[];
  onChange: (facts: DiagramFact[] | undefined) => void;
}) {
  const addFact = (): DiagramFact => ({ id: crypto.randomUUID(), label: '', points: 0 });
  const edit = (id: string, patch: Partial<DiagramFact>) =>
    onChange(facts?.map(fact => fact.id === id ? { ...fact, ...patch } : fact));

  return <fieldset>
    <legend>Attendus élémentaires</legend>
    {!facts ? <button type="button" className="secondary-button" onClick={() => onChange([addFact(), addFact()])}>
      Décomposer « {label || 'ce sous-critère'} »
    </button> : <>
      <p>La correction directe du schéma évalue les faits visibles. Répartis les points du sous-critère entre les attendus.</p>
      {facts.map((fact, index) => <div className="criterion-fields" key={fact.id}>
        <label>Attendu {index + 1}<input maxLength={500} value={fact.label}
          onChange={event => edit(fact.id, { label: event.target.value })} /></label>
        <label>Points de l’attendu {index + 1}<input type="number" min="0.001" step="0.001" value={fact.points}
          onChange={event => edit(fact.id, { points: Number(event.target.value) })} /></label>
        <button type="button" className="icon-button" disabled={facts.length <= 2}
          aria-label={'Supprimer l’attendu ' + (index + 1)}
          onClick={() => onChange(facts.filter(item => item.id !== fact.id))}>×</button>
      </div>)}
      <div className="rubric-actions">
        <button type="button" className="secondary-button" disabled={facts.length >= 12}
          onClick={() => onChange([...facts, addFact()])}>Ajouter un attendu</button>
        <button type="button" className="secondary-button" onClick={() => onChange(undefined)}>Retirer la décomposition</button>
      </div>
    </>}
  </fieldset>;
}
