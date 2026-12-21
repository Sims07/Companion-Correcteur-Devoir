import cleanDiagramUrl from '../../assets/pilot/scientific-mitosis-10.webp';
import intermediateDiagramUrl from '../../assets/pilot/scientific-mitosis-5.webp';
import poorDiagramUrl from '../../assets/pilot/scientific-mitosis-0.webp';
import correctPointerDiagramUrl from '../../assets/pilot/scientific-mitosis-labels-control.svg';
import swappedPointerDiagramUrl from '../../assets/pilot/scientific-mitosis-labels-swapped.svg';
import classroomR1Url from '../../assets/pilot/classroom-mitosis-r1.webp';
import classroomR2Url from '../../assets/pilot/classroom-mitosis-r2.webp';
import classroomR3Url from '../../assets/pilot/classroom-mitosis-r3.webp';
import { type ScientificDiagramFixtureId } from '../../domain/scientificDiagramFixtures.ts';
import { scientificDiagramSensitivitySvg, type DiagramSensitivityCaseId } from '../../domain/scientificDiagramSensitivity.ts';

export const fixtureImageUrls: Record<ScientificDiagramFixtureId, string> = {
  A: cleanDiagramUrl, B: intermediateDiagramUrl, C: poorDiagramUrl,
  D: correctPointerDiagramUrl, E: swappedPointerDiagramUrl,
  R1: classroomR1Url, R2: classroomR2Url, R3: classroomR3Url,
};

/** Bundled raster art is passed directly to the normal image preparer.
 * Only the old D/E SVG controls require device-local rasterization. */
export async function prepareBundledDiagramFile(id: ScientificDiagramFixtureId, vectorWidth?: number): Promise<File> {
  const response = await fetch(fixtureImageUrls[id], { cache: 'force-cache' });
  if (!response.ok) throw new Error('Image intégrée indisponible pour le cas ' + id);
  const blob = await response.blob();
  if (id !== 'D' && id !== 'E') {
    return new File([blob], 'mitose-' + id + '.webp', { type: 'image/webp' });
  }
  const blobUrl = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = blobUrl;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('Dimensions du dessin impossibles à lire.');
    const canvas = document.createElement('canvas');
    canvas.width = vectorWidth ?? image.naturalWidth;
    canvas.height = Math.round(image.naturalHeight * canvas.width / image.naturalWidth);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Conversion locale du dessin impossible.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
      (result) => result ? resolve(result) : reject(new Error('Conversion PNG impossible.')), 'image/png',
    ));
    return new File([png], 'mitose-' + id + '.png', { type: 'image/png' });
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

/** Always rasterize synthetic SVGs in the browser before sending pixels to the
 * ordinary evaluator. Never send an SVG as a prompt or to a model endpoint. */
export async function prepareSensitivityImage(id: DiagramSensitivityCaseId): Promise<File> {
  const svg = new Blob([scientificDiagramSensitivitySvg(id)], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svg);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('Schéma vectoriel non lisible.');
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Conversion locale impossible.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0);
    const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
      (blob) => blob ? resolve(blob) : reject(new Error('Création du PNG impossible.')), 'image/png',
    ));
    return new File([png], 'relations-' + id + '.png', { type: 'image/png' });
  } finally {
    URL.revokeObjectURL(url);
  }
}
