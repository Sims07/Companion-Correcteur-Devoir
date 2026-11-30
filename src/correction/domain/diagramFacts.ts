import { normalizeGradeScore, sumGradeScores } from '../../shared/domain/scorePrecision.ts';

export interface DiagramFact {
  id: string;
  label: string;
  points: number;
}

export const DIAGRAM_FACT_STATES = ['present', 'absent', 'unreadable'] as const;
type FactState = typeof DIAGRAM_FACT_STATES[number];
export interface DiagramFactObservation { state: FactState; evidence: string }

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseDiagramFacts(value: unknown, maximum: number): DiagramFact[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length < 2 || value.length > 12) throw new Error('Saisissez entre 2 et 12 attendus élémentaires.');
  const seen = new Set<string>();
  const facts = value.map((item): DiagramFact => {
    if (!record(item) || typeof item.id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(item.id) || seen.has(item.id)
      || typeof item.label !== 'string' || !item.label.trim() || item.label.length > 500
      || typeof item.points !== 'number' || !Number.isFinite(item.points) || item.points <= 0
      || normalizeGradeScore(item.points) !== item.points) throw new Error('Attendu élémentaire invalide.');
    seen.add(item.id);
    return { id: item.id, label: item.label.trim(), points: item.points };
  });
  if (Math.abs(sumGradeScores(facts.map(fact => fact.points)) - maximum) > .0001) {
    throw new Error('Le total des attendus élémentaires doit correspondre aux points du sous-critère.');
  }
  return facts;
}

export function readDiagramFactObservations(value: unknown, ids: readonly string[]): Record<string, DiagramFactObservation> {
  if (!record(value) || Object.keys(value).length !== ids.length || ids.some(id => !Object.hasOwn(value, id))) {
    throw new Error('Sortie schéma invalide [diagram-output:invalid-shape] : attendus élémentaires manquants ou inconnus.');
  }
  return Object.fromEntries(ids.map(id => {
    const item = value[id];
    if (!record(item) || !DIAGRAM_FACT_STATES.includes(item.state as FactState)
      || typeof item.evidence !== 'string' || !item.evidence.trim()) {
      throw new Error('Sortie schéma invalide [diagram-output:invalid-shape] : état ou preuve de l’attendu manquant.');
    }
    return [id, { state: item.state as FactState, evidence: item.evidence.trim() }];
  }));
}

export function scoreDiagramFacts(facts: readonly DiagramFact[], value: unknown) {
  const observations = readDiagramFactObservations(value, facts.map(fact => fact.id));
  const unreadable = facts.filter(fact => observations[fact.id]!.state === 'unreadable');
  return {
    points: sumGradeScores(facts.filter(fact => observations[fact.id]!.state === 'present').map(fact => fact.points)),
    evidence: facts.map(fact => fact.label + ' : ' + observations[fact.id]!.evidence).join('\n'),
    ...(unreadable.length ? { assessmentStatus: 'not-evaluated' as const, evidenceStatus: 'needs-review' as const,
      questionForTeacher: 'Vérifier sur le schéma : ' + unreadable.map(fact => fact.label).join(' · ') } : {}),
  };
}
