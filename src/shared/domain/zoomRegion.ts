import type { ImageInput } from './imageInput.ts';

/** A region is expressed in fractions of the ORIGINAL image, not the 1300px Vision preview. */
export interface ZoomRegion {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ZoomEvidence {
  region: ZoomRegion;
  image: ImageInput;
  sourceWidth: number;
  sourceHeight: number;
  cropWidth: number;
  cropHeight: number;
}

/** Prevent out-of-bounds reads and pathological requests from untrusted tool arguments. */
export function validateZoomRegion(input: unknown, pageCount: number): ZoomRegion {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Région de zoom invalide.');
  const value = input as Record<string, unknown>;
  const page = value.page;
  if (!Number.isSafeInteger(page) || (page as number) < 1 || (page as number) > pageCount) throw new Error('Page de zoom inconnue.');
  for (const key of ['x', 'y', 'width', 'height'] as const) {
    if (typeof value[key] !== 'number' || !Number.isFinite(value[key])) throw new Error('Coordonnées de zoom invalides.');
  }
  const region = { page: page as number, x: value.x as number, y: value.y as number,
    width: value.width as number, height: value.height as number };
  if (region.x < 0 || region.y < 0 || region.width < 0.04 || region.height < 0.04
      || region.width > 0.8 || region.height > 0.8
      || region.x + region.width > 1.000001 || region.y + region.height > 1.000001) {
    throw new Error('Zone de zoom hors limites (minimum 4 %, maximum 80 % par axe).');
  }
  return region;
}

