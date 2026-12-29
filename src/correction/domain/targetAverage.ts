import { isBonus } from './notebookBonus.ts';
import { readNotebookResults } from './voiceNotebookResults.ts';
import { normalizedResults, scaleImpact } from './scaleImpact.ts';
import type { Notebook } from './voiceNotebook.ts';

export interface TargetOptions {
  target: number;
  step: number;
  keepTotal: boolean;
  noLoss: boolean;
  keepRank: boolean;
}
export interface Scenario {
  values: number[];
  average: number;
  losses: number;
  gain: number;
  count: number;
  movement: number;
}

type Move = { from:number; to:number; slope:number; limit:number };

function rankChanged(rows: ReturnType<typeof scaleImpact>['rows']) {
  const sorted = [...rows].sort((a,b) => a.score - b.score);
  return sorted.some((r,i) => i > 0 && (r.next < sorted[i-1].next ||
    (r.score === sorted[i-1].score) !== (r.next === sorted[i-1].next)));
}

// Estimate promising transfers by their mean slope, then verify every proposal
// with the same anchored, rounded scores as the manual editor.
export function findScenarios(book: Notebook, options: TargetOptions): Scenario[] {
  const { target, step, keepTotal, noLoss, keepRank } = options;
  const before = normalizedResults(book);
  const gap = target - before.average;
  if (!before.scores.length || !(target >= 0 && target <= 20) ||
      ![0.1,0.25,0.5,1].includes(step) || Math.abs(gap) < 0.005 || (noLoss && gap < 0)) return [];
  const complete = book.copies.filter(c => book.questions.every(q => Object.hasOwn(c.points,q.id)));
  const cents = book.questions.map(q => Math.round(q.maxPoints * 1000));
  const unit = Math.round(step * 1000);
  const total = readNotebookResults(book).max;
  const slopes = book.questions.map(({ id,maxPoints }) => maxPoints ?
    complete.reduce((sum,c) => sum + c.points[id],0) / complete.length / maxPoints * 20 - target : 0);
  const moves: Move[] = [];
  const start = book.bonus || keepTotal ? 0 : -1;
  for (let from=start; from<cents.length; from++) {
    for (let to=start; to<cents.length; to++) {
      if (isBonus(book, book.questions[from]?.id) || isBonus(book, book.questions[to]?.id)) continue;
      if (from === to || cents[from] === 0 || cents[to] === 0) continue;
      const slope = (slopes[to] ?? 0) - (slopes[from] ?? 0);
      const limit = Math.floor(Math.min(from < 0 ? Infinity : cents[from]-1,
        to < 0 ? Infinity : 10000000-cents[to]) / unit);
      if (slope * gap > 0 && limit > 0) moves.push({ from,to,slope,limit });
    }
  }
  moves.sort((a,b) => Math.abs(b.slope) - Math.abs(a.slope));
  const found: Scenario[] = [];
  const seen = new Set<string>();
  function propose(parts: [Move,number][]) {
    const next = [...cents];
    for (const [{from,to},steps] of parts) {
      if (from >= 0) next[from] -= steps * unit;
      if (to >= 0) next[to] += steps * unit;
    }
    const key = next.join(',');
    if (seen.has(key)) return;
    seen.add(key);
    const changes = new Map<string,number>();
    let movement = 0;
    for (const [i,value] of next.entries()) {
      if (value === cents[i]) continue;
      if (value <= 0 || value > 10000000) return;
      movement += Math.abs(cents[i]-value);
      changes.set(book.questions[i].id,value/1000);
    }
    const impact = scaleImpact(book,changes);
    const average = impact.after.average;
    if (Math.abs(average-target) >= Math.abs(gap)-1e-9 || (noLoss && impact.losses.length) ||
        (keepRank && rankChanged(impact.rows))) return;
    found.push({ values:next.map(v => v/1000), average, count:changes.size, movement: movement/10,
      losses:impact.losses.length, gain:Math.max(0,...impact.rows.map(r => r.delta)) });
  }
  function nearby(move:Move, remaining:number) {
    const ideal = Math.min(move.limit,Math.abs(remaining * total / (move.slope * step)));
    return [...new Set([1,Math.floor(ideal),Math.ceil(ideal)])].filter(v => v > 0);
  }
  const pool = moves.slice(0,100);
  for (const move of pool) {
    for (const k of nearby(move,gap)) propose([[move,k]]);
  }
  for (const first of pool.slice(0,16)) {
    const k = Math.max(1,Math.min(first.limit,Math.round(gap * total / (2 * first.slope * step))));
    const remaining = gap - k * first.slope * step / total;
    if (remaining * gap <= 0) continue;
    for (const second of pool.slice(0,16)) {
      if (first === second) continue;
      for (const j of nearby(second,remaining)) propose([[first,k],[second,j]]);
    }
  }
  const error = (s:Scenario) => Math.round(Math.abs(s.average-target)*1e8);
  found.sort((a,b) => error(a)-error(b) || a.losses-b.losses || a.count-b.count ||
    a.movement-b.movement || a.gain-b.gain);
  return found.slice(0,3);
}
