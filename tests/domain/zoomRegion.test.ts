import { describe, expect, it } from 'vitest';
import { validateZoomRegion } from '../../src/shared/domain/zoomRegion.ts';
import { redundantInspection } from '../../src/shared/domain/adaptiveDiagramZoom.ts';
import { validateZoomRegion as legacyValidate } from '../../src/shared/adapters/image/cropOriginalDiagram.ts';

describe('pure zoom region contract', () => {
  it('validates fractional regions and identifies duplicates without browser APIs', () => {
    const region = validateZoomRegion({ page: 1, x: 0.1, y: 0.2, width: 0.3, height: 0.4 }, 2);
    expect(redundantInspection(region, { ...region })).toBe(true);
    expect(redundantInspection(region, { ...region, page: 2 })).toBe(false);
    expect(legacyValidate).toBe(validateZoomRegion);
  });
  it('rejects invalid pages and out-of-bounds regions', () => {
    expect(() => validateZoomRegion({ page: 3, x: 0.1, y: 0.2, width: 0.3, height: 0.4 }, 2)).toThrow();
    expect(() => validateZoomRegion({ page: 1, x: 0.9, y: 0.2, width: 0.3, height: 0.4 }, 2)).toThrow();
  });
});
