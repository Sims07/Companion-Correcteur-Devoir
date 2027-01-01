import { individualBonusPoints } from './individualBonus.ts';
import { bonusAllocationStep, isBonus, suggestBonus } from './notebookBonus.ts';
import { findScenarios, type Scenario, type TargetOptions } from './targetAverage.ts';
import { rescale, type Notebook } from './voiceNotebook.ts';
import { readNotebookResults } from './voiceNotebookResults.ts';

export type SearchRequest = { book: Notebook } & (
  { mode: 'average'; options: TargetOptions } |
  { mode: 'bonus'; id: string; capped: boolean; initial?: Map<string,number> }
);
export type SearchUpdate = { checked: number; best?: Scenario; done: boolean };

const millis = (n: number) => Math.round(n * 1000);
const sum = (ns: number[]) => ns.reduce((a,b) => a+b,0);

type Candidate = {
  scenario: Scenario;
  error: number;
  denominator: number;
  gain: bigint;
};

// Compare rational distances without losing precision when the scale changes.
function better(a: Candidate, b: Candidate) {
  const difference = BigInt(a.error) * BigInt(b.denominator) - BigInt(b.error) * BigInt(a.denominator);
  if (difference) return difference < 0n;
  const x = a.scenario, y = b.scenario;
  const tie = x.losses - y.losses || x.count - y.count || x.movement - y.movement;
  return tie ? tie < 0 : a.gain * BigInt(b.denominator) < b.gain * BigInt(a.denominator);
}

/** Search the step lattice. Each active question retains its own remainder modulo the step.
 * A bonus adds integral cent or thousandth increments to ordinary questions while freezing the chosen one. */
export function searchScale(request: SearchRequest, report: (update: SearchUpdate) => void = () => {}): SearchUpdate {
  const { book } = request;
  const options = request.mode === 'average' ? request.options : undefined;
  const bonus = request.mode === 'bonus' ? request : undefined;
  const result = readNotebookResults(book);
  const copies = book.copies.filter((_,i) => result.rows[i].total !== null);
  const personal = copies.map(copy => millis(individualBonusPoints(copy)));
  const hasPersonal = personal.some(value => value > 0);
  const original = result.rows.flatMap(r => r.total === null ? [] : [millis(r.total)]);
  const order = original.map((_,i) => i).sort((a,b) => original[a]-original[b]);
  const base = millis(result.max);
  const cap = (bonus ? bonus.capped : book.bonus?.capped) ? base : Infinity;
  const fixed = !!(bonus || book.bonus || options?.keepTotal);
  const unit = options ? millis(options.step) : bonus ? millis(bonusAllocationStep(book, bonus.id, bonus.initial)) : 10;
  const goal = options ? Math.round(options.target * 100) : 0;
  const weights = book.questions.map(q => millis(q.maxPoints));
  const source = bonus ? weights[book.questions.findIndex(q => q.id === bonus.id)] : 0;
  if (options && (![100,250,500,1000].includes(unit) || unit/1000 !== options.step ||
      goal/100 !== options.target || goal<0 || goal>2000)) throw new Error('Objectif ou pas invalide.');
  if (book.questions.some((q,i) => weights[i]/1000 !== q.maxPoints)) throw new Error('Précision du barème invalide.');
  if (!copies.length || !base || !unit || (bonus && (!source || isBonus(book,bonus.id)))) throw new Error('Données insuffisantes.');
  // During redistribution all gains are non-negative. No individual question
  // can contribute more than the remaining headroom of the student.
  const baseline = copies.map(copy => sum(book.questions.map(q => millis(copy.points[q.id]))));
  const variables = book.questions.flatMap((q,i) => {
    if (!weights[i] || isBonus(book,q.id) || bonus?.id === q.id) return [];
    const start = bonus ? 0 : Math.floor((weights[i]-1)/unit);
    const min = weights[i] - start*unit;
    const limit = Math.floor((10000000-min)/unit);
    const scores = (k: number) => copies.map((copy,j) => {
      if (k === start) return bonus ? 0 : millis(copy.points[q.id]);
      const anchor = copy.scoreAnchors && Object.hasOwn(copy.scoreAnchors,q.id) ? copy.scoreAnchors[q.id] :
        { points: copy.points[q.id], maxPoints: q.maxPoints };
      const adjusted = millis(rescale(anchor,(min+k*unit)/1000));
      return bonus ? Math.min(adjusted-millis(copy.points[q.id]),Math.max(0,cap-baseline[j])) : adjusted;
    });
    return [{ i, min, start, limit, scores }];
  });
  const active = new Set(variables.map(v => v.i));
  const frozen = bonus ? baseline.map(s => Math.min(s,cap)) : copies.map(copy => sum(book.questions.map((q,i) => active.has(i) ? 0 : millis(copy.points[q.id]))));
  const startBudget = sum(variables.map(v => v.start));
  const budget = startBudget + source/unit;
  const n = variables.length;
  const capacity = Array<number>(n+1).fill(0);
  for (let i=n-1;i>=0;i--) capacity[i] = capacity[i+1]+variables[i].limit;
  const values = weights.slice();
  let checked = 0;
  let best: Candidate | undefined;
  let last = 0, nodes = 0;
  let sent: Candidate | undefined;
  const snapshot = (done: boolean): SearchUpdate => ({ checked, best: best?.scenario, done });

  function publish() {
    if (best !== sent && Date.now()-last >= 150) {
      sent = best;
      report(snapshot(false));
      last = Date.now();
    }
  }

  function consider(raw: number[], denominator: number, count: number, movement: number) {
    checked++;
    const scores = raw.map((s, i) => Math.min(s + Math.min(personal[i], Math.max(0, denominator-s)), cap));
    const total = sum(scores);
    const error = bonus ? -total : Math.abs(total*2000-goal*copies.length*denominator);
    if (best && (bonus ? error >= best.error : BigInt(error)*BigInt(best.denominator) > BigInt(best.error)*BigInt(denominator))) return;
    if (options?.keepRank && order.some((i,j) => j && Math.sign(scores[i]-scores[order[j-1]]) !==
        Math.sign(original[i]-original[order[j-1]]))) return;
    let losses = 0, gain = 0n;
    for (let i=0;i<scores.length;i++) {
      const delta = BigInt(scores[i])*BigInt(base)-BigInt(original[i])*BigInt(denominator);
      if (delta < 0n) losses++;
      if (delta > gain) gain = delta;
    }
    if (options?.noLoss && losses) return;
    const scenario = { values:values.map(v => v/1000), average:total*20/(copies.length*denominator),
      count, movement: movement/10, losses, gain:Number(gain)*20/(base*denominator) };
    const candidate = { scenario, error, denominator, gain };
    if (best && !better(candidate,best)) return;
    best = candidate;
    publish();
  }

  // Seed with the unchanged scale and the rapid proposal, verifying both against the same rules.
  if (!bonus) consider(baseline,base,0,0);
  const seed = bonus ? bonus.initial ?? suggestBonus(book,bonus.id) : undefined;
  const initial = options ? findScenarios(book,options)[0]?.values.map(millis) :
    weights.map((w,i) => w+millis(seed?.get(book.questions[i].id) ?? 0));
  if (initial && initial.every((w,i) => Number.isInteger(w) && w <= 10000000 &&
      (active.has(i) ? w>0 && (!bonus || w>=weights[i]) && (w-weights[i])%unit===0 : w===weights[i]))) {
    const raw = frozen.slice();
    let count = 0, movement = 0;
    for (const v of variables) {
      values[v.i] = initial[v.i];
      if (values[v.i] !== weights[v.i]) count++;
      movement += Math.abs(values[v.i]-weights[v.i]);
      v.scores((values[v.i]-v.min)/unit).forEach((s,j) => raw[j]+=s);
    }
    if (sum(values) === sum(weights)+source || !fixed) {
      consider(raw,fixed ? base : sum(values),count,movement);
    }
  }

  // Bound remaining uncapped class totals by dynamic programming. For very large
  // budgets skip the optional cache, never any admissible assignments.
  const cache = fixed && n*(budget+1)**2 <= 8000000 && n*(budget+1)*copies.length <= 2000000;
  const table = cache ? variables.map(v => Array.from({length:Math.min(budget,v.limit)+1},(_,k) => v.scores(k))) : [];
  const high: number[][] = [], low: number[][] = [];
  if (cache) {
    high[n] = [0]; low[n] = [0];
    for (let i=n-1;i>=0;i--) {
      high[i] = []; low[i] = [];
      const totals = table[i].map(sum);
      for (let b=0;b<=Math.min(budget,capacity[i]);b++) {
        let hi = -Infinity, lo = Infinity;
        for (let k=Math.max(0,b-capacity[i+1]);k<=Math.min(b,totals.length-1);k++) {
          hi = Math.max(hi,totals[k]+high[i+1][b-k]);
          lo = Math.min(lo,totals[k]+low[i+1][b-k]);
        }
        high[i].push(hi); low[i].push(lo);
      }
    }
  }

  // Follow the best uncapped allocation first. If it also reaches the bound
  // with the cap applied, the root is certified without enumerating all splits.
  if (bonus && cache && budget <= capacity[0]) {
    let b = budget;
    const raw = frozen.slice();
    let count = 0;
    for (const [i,v] of variables.entries()) {
      const k = table[i].findIndex((row,k) => k<=b && sum(row)+high[i+1][b-k] === high[i][b]);
      values[v.i] = v.min+k*unit;
      table[i][k].forEach((value,j) => raw[j]+=value);
      if (k) count++;
      b -= k;
    }
    consider(raw,base,count,budget*unit);
  }

  // A class sum is an integer number of thousandths. This lower bound also applies
  // when the requested mean falls strictly between two attainable sums.
  const residue = goal*copies.length*base % 2000;
  const minimumError = fixed ? Math.min(residue,2000-residue) : 0;
  function visit(i: number, left: number, raw: number[], count: number, movement: number, denominator: number) {
    if (++nodes % 1024 === 0) publish();
    if (left > capacity[i]) return;
    if (best && !bonus && best.error === minimumError && !best.scenario.losses && count > best.scenario.count) return;
    if (cache && best && !hasPersonal) {
      const current = sum(raw);
      const upper = Math.min(current+high[i][left],cap*copies.length);
      if (bonus && upper <= -best.error) return;
      const target = goal*copies.length*base;
      if (!bonus && (upper*2000 < target-best.error ||
          (cap === Infinity && (current+low[i][left])*2000 > target+best.error))) return;
    }
    if (i===n) { consider(raw,denominator,count,movement); return; }
    const v = variables[i];
    const min = Math.max(0,left-capacity[i+1]), max = Math.min(left,v.limit);
    const center = Math.min(max,Math.max(min,v.start));
    for (let d=0;d<=Math.max(center-min,max-center);d++) {
      for (const k of d ? [center+d,center-d] : [center]) {
        if (k<min || k>max) continue;
        if (k!==v.start && !bonus && best?.error === minimumError && !best.scenario.losses &&
            count >= best.scenario.count) continue;
        const row = cache ? table[i][k] : v.scores(k);
        values[v.i] = v.min+k*unit;
        visit(i+1,left-k,raw.map((s,j) => s+row[j]),count+Number(k!==v.start),
          movement+Math.abs(k-v.start)*unit,denominator);
      }
    }
  }

  for (let d=0;d<=(fixed ? 0 : Math.max(budget,capacity[0]-budget));d++) {
    if (!fixed && best && !best.error && !best.scenario.losses && best.scenario.count <= 1 &&
        d*unit > best.scenario.movement*10) break;
    for (const b of d ? [budget+d,budget-d] : [budget]) {
      if (b>=0 && b<=capacity[0]) visit(0,b,frozen,0,0,fixed ? base : base+(b-budget)*unit);
    }
  }
  return snapshot(true);
}
