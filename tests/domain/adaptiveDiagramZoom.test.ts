import { expect, it } from 'vitest';
import { redundantInspection, requestedInspection, withVisualInspectionSchema } from '../../src/shared/domain/adaptiveDiagramZoom.ts';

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

const visual = { kind: 'visual', detail: 'Pointe', reason: 'Petit détail', zone: 'En haut', verify: 'Cible' };

it('déclare une demande visuelle facultative et garde le contrat final intact', () => {
  const format = { type: 'object', required: ['criteria'], additionalProperties: false, properties: { criteria: {} } };
  expect(withVisualInspectionSchema(format)).toMatchObject({
    required: ['criteria'], additionalProperties: false,
    properties: { criteria: {}, inspection: {
      required: Object.keys(visual), additionalProperties: false,
      properties: { kind: { const: 'visual' }, verify: { pattern: String.raw`\S` } },
    } },
  });
  expect(format.properties).toEqual({ criteria: {} });
});

it('répare une accolade racine et distingue le doute visuel du doute de barème', () => {
  const { kind, ...expected } = visual;
  expect(requestedInspection(JSON.stringify({ inspection: visual }).slice(0, -1))).toEqual(expected);
  expect(requestedInspection('{"criteria":{"criterion":{"questionForTeacher":"Comment noter ?"}}}')).toBeUndefined();
});

it.each([{ kind: 'rubric' }, { zone: '   ' }, { verify: '' }, { unknown: 1 }])('rejette une demande hors contrat (%j)', invalid => {
  expect(requestedInspection(JSON.stringify({ inspection: { ...visual, ...invalid } }))).toBeUndefined();
});
