import { expect, it } from 'vitest';
import { createNotebook } from '../../src/correction/domain/voiceNotebook.ts';
import { scaleImpact } from '../../src/correction/domain/scaleImpact.ts';

it('compares the same complete copies on 20 without writing a revision', () => {
  const notebook = createNotebook('ds', ['a','b'].map(id => ({ id, label:id, maxPoints:5 })));
  notebook.copies = [
    { id:'1', label:'Mia', points:{ a:0,b:5 } },
    { id:'2', label:'Leo', points:{ a:5,b:0 } },
    { id:'3', label:'Sam', points:{ a:2,b:2 } },
    { id:'4', label:'Eve', points:{ b:1 } },
  ];
  const initial = structuredClone(notebook);
  const impact = scaleImpact(notebook, new Map([['a',15]]));
  expect(impact.rows.map(r => r.next)).toEqual([5,15,8]);
  expect(impact.losses.map(r => r.label)).toEqual(['Mia']);
  expect(impact.gains).toHaveLength(1);
  expect(impact.stable).toBe(1);
  expect(impact.after).toMatchObject({ median:8, passed:1 });
  expect(notebook).toEqual(initial);
});
