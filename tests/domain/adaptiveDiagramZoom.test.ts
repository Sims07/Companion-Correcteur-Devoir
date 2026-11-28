import { expect, it } from 'vitest';
import { redundantInspection, requestedInspection } from '../../src/shared/domain/adaptiveDiagramZoom.ts';

it('distinguishes a repeated region from a useful tighter crop or another page', () => {
  const box = { page: 1, x: .2, y: .2, width: .4, height: .4 };
  expect(redundantInspection(box, { ...box, x: .21 })).toBe(true);
  expect(redundantInspection(box, { ...box, width: .15 })).toBe(false);
  expect(redundantInspection(box, { ...box, page: 2 })).toBe(false);
});

it('requires all four details for visual escalation', () => {
  expect(requestedInspection('{"inspection":{"kind":"visual","detail":"illisible"}}')).toBeUndefined();
  expect(requestedInspection('incomplete')).toBeUndefined();
});
