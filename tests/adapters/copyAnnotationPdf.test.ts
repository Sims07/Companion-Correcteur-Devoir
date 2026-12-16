import { expect, it } from 'vitest';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createCopyAnnotationPdf } from '../../src/correction/adapters/files/copyAnnotationPdf.ts';

const image = { base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC', mimeType: 'image/png' };

it('exports the score, appreciation, every image page and all remarks except explicit exclusions', async () => {
  const pdf = createCopyAnnotationPdf({
    assignmentTitle: 'Étude de la membrane', studentLabel: 'Copie 1', score: 1.67, maximum: 2, finalized: true,
    appreciation: 'Très bon dessin !', images: [image, image],
    annotations: [
      { id: 'one', message: 'Souligne le titre.', tone: 'improvement', status: 'accepted', placement: { pageNumber: 2, x: 300, y: 700 } },
      { id: 'two', message: 'Excellente légende.', tone: 'positive', status: 'accepted', placement: { pageNumber: 1, x: 300, y: 300 } },
      { id: 'three', message: 'Suggestion exclue.', status: 'suggested', excludedFromPdf: true, placement: { pageNumber: 1, x: 500, y: 500 } },
      { id: 'four', message: 'Suggestion incluse.', status: 'suggested', placement: { pageNumber: 1, x: 550, y: 600 } },
    ],
  });
  expect(pdf.type).toBe('application/pdf');
  const document = getDocument({ data: new Uint8Array(await pdf.arrayBuffer()), useSystemFonts: true });
  try {
    const loaded = await document.promise;
    expect(loaded.numPages).toBe(3);
    const text = async (number: number) => (await (await loaded.getPage(number)).getTextContent()).items
      .flatMap((item) => 'str' in item ? [item.str] : []).join(' ');
    expect(await text(1)).toContain('Note validée : 1,67 / 2');
    expect(await text(1)).toContain('Très bon dessin !');
    expect(await text(1)).toContain('À améliorer · Page 2 · Souligne le titre.');
    expect(await text(1)).toContain('Réussite · Page 1 · Excellente légende.');
    expect(await text(1)).toContain('Suggestion incluse.');
    expect(await text(1)).not.toContain('Suggestion exclue.');
    expect(await text(2)).not.toContain('Suggestion exclue.');
    expect(await text(2)).toContain('Suggestion incluse.');
    expect(await text(2)).toContain('Copie · page 1 / 2');
    expect(await text(2)).toContain('+');
    expect(await text(3)).toContain('Copie · page 2 / 2');
    expect(await text(3)).toContain('!');
  } finally {
    await document.destroy();
  }
});

it('keeps long overflowing notes in the summary and does not widen unannotated sheets', async () => {
  const blob = createCopyAnnotationPdf({
    assignmentTitle: 'Exercice', studentLabel: 'Copie fictive', score: 2, maximum: 3, finalized: true,
    appreciation: '', images: [image, image],
    annotations: Array.from({ length: 16 }, (_, index) => ({
      id: String(index),
      message: `Remarque ${index + 1} : ${'Relier les deux exemples et expliquer les étapes du raisonnement. '.repeat(5)}`,
      status: 'accepted' as const,
      placement: { pageNumber: 1, x: 20, y: 20 + index * 6 },
    })),
  });
  const document = getDocument({ data: new Uint8Array(await blob.arrayBuffer()), useSystemFonts: true });
  try {
    const loaded = await document.promise;
    const annotated = await loaded.getPage(loaded.numPages - 1);
    const blank = await loaded.getPage(loaded.numPages);
    expect(annotated.view[2]).toBeGreaterThan(blank.view[2]);
    const text = async (n: number) => (await (await loaded.getPage(n)).getTextContent()).items
      .flatMap((item) => 'str' in item ? [item.str] : []).join(' ');
    expect(await text(loaded.numPages - 1)).toContain('Suite : voir les annotations');
    const summary = await Promise.all(Array.from({ length: loaded.numPages - 2 }, (_, index) => text(index + 1)));
    expect(summary.join(' ')).toContain('Remarque 16');
  } finally {
    await document.destroy();
  }
});
