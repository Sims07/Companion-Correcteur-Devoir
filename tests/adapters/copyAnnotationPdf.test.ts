import { expect, it } from 'vitest';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createCopyAnnotationPdf } from '../../src/correction/adapters/files/copyAnnotationPdf.ts';

const image = { base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC', mimeType: 'image/png' };

it('exports the score, appreciation, every image page and all remarks except explicit exclusions', async () => {
  const pdf = createCopyAnnotationPdf({
    assignmentTitle: 'Étude de la membrane', studentLabel: 'Copie 1', score: 1.67, maximum: 2, finalized: true,
    appreciation: 'Très bon dessin !', images: [image, image], annotationCriterionPages: [{ criterionId: 'titre', pageNumber: 1 }],
    annotations: [
      { id: 'one', message: 'Souligne le titre.', tone: 'improvement', status: 'accepted', placement: { pageNumber: 2, x: 300, y: 700 } },
      { id: 'two', message: 'Excellente légende.', tone: 'positive', status: 'accepted', placement: { pageNumber: 1, x: 300, y: 300 } },
      { id: 'three', message: 'Suggestion exclue.', status: 'suggested', excludedFromPdf: true, placement: { pageNumber: 1, x: 500, y: 500 } },
      { id: 'four', message: 'Suggestion incluse.', status: 'suggested', criterionId: 'titre' },
      { id: 'five', message: 'Conseil sur la copie entière.', status: 'suggested' },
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
    expect(await text(1)).not.toContain('Souligne le titre.');
    expect(await text(1)).not.toContain('Excellente légende.');
    expect(await text(1)).not.toContain('Suggestion incluse.');
    expect(await text(1)).not.toContain('Suggestion exclue.');
    expect(await text(2)).not.toContain('Suggestion exclue.');
    expect(await text(2)).toContain('Suggestion incluse.');
    expect(await text(2)).toContain('Copie · page 1 / 2');
    expect(await text(2)).toContain('+');
    expect(await text(2)).toContain('Excellente légende.');
    expect(await text(3)).toContain('Copie · page 2 / 2');
    expect(await text(3)).toContain('!');
    expect(await text(3)).toContain('Souligne le titre.');
    expect(await text(3)).toContain('Remarque générale :');
    expect(await text(3)).toContain('Conseil sur la copie entière.');
    expect(await text(2)).not.toContain('Conseil sur la copie entière.');
  } finally {
    await document.destroy();
  }
});

it('continues overflowing notes immediately after their scan and does not widen unannotated sheets', async () => {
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
    const text = async (n: number) => (await (await loaded.getPage(n)).getTextContent()).items
      .flatMap((item) => 'str' in item ? [item.str] : []).join(' ');
    const allPages = await Promise.all(Array.from({ length: loaded.numPages }, (_, index) => text(index + 1)));
    const main = allPages.findIndex(page => page.includes('Copie · page 1 / 2'));
    expect(main).toBeGreaterThan(0);
    const annotated = await loaded.getPage(main + 1);
    const blank = await loaded.getPage(loaded.numPages);
    expect(annotated.view[2]).toBeGreaterThan(blank.view[2]);
    expect(allPages[main]).toContain('Annotations : suite');
    expect(allPages[main + 1]).toContain('Annotations de la page 1 · suite');
    const placed = allPages.slice(main, -1).join(' ');
    for (let number = 1; number <= 16; number += 1) expect(placed).toContain(`Remarque ${number} :`);
  } finally {
    await document.destroy();
  }
});

it('places all 26 suggestions from a six-page copy beside their associated scan', async () => {
  const blob = createCopyAnnotationPdf({
    assignmentTitle: 'Exercice', studentLabel: 'Copie fictive', score: 2, maximum: 3, finalized: true,
    appreciation: '', images: Array.from({ length: 6 }, () => image),
    annotationCriterionPages: Array.from({ length: 6 }, (_, index) => ({ criterionId: String(index), pageNumber: index + 1 })),
    annotations: Array.from({ length: 26 }, (_, index) => ({
      id: String(index), criterionId: String(index % 6), status: 'suggested' as const,
      message: `Remarque N${String(index + 1).padStart(2, '0')} : une remarque précise sans repère visuel.`,
    })),
  });
  const document = getDocument({ data: new Uint8Array(await blob.arrayBuffer()), useSystemFonts: true });
  try {
    const loaded = await document.promise;
    expect(loaded.numPages).toBe(7);
    const cover = (await (await loaded.getPage(1)).getTextContent()).items
      .flatMap(item => 'str' in item ? [item.str] : []).join(' ');
    expect(cover).not.toContain('Remarque N');
    for (let index = 0; index < 6; index += 1) {
      const page = await loaded.getPage(loaded.numPages - 5 + index);
      const text = (await page.getTextContent()).items.flatMap(item => 'str' in item ? [item.str] : []).join(' ');
      expect(text).toContain(`Copie · page ${index + 1} / 6`);
      expect(text.match(/Remarque N\d{2}/g)).toEqual(Array.from({ length: 26 }, (_, note) => note)
        .filter(note => note % 6 === index).map(note => `Remarque N${String(note + 1).padStart(2, '0')}`));
    }
  } finally { await document.destroy(); }
});


it('retains the text-only summary if the PDF has no scanned pages', async () => {
  const blob = createCopyAnnotationPdf({
    assignmentTitle: 'Exercice', studentLabel: 'Copie fictive', score: 2, maximum: 3, finalized: true,
    appreciation: '', images: [], annotations: [{ id: 'one', status: 'suggested', message: 'Conseil sans scan.' }],
  });
  const document = getDocument({ data: new Uint8Array(await blob.arrayBuffer()), useSystemFonts: true });
  try {
    const loaded = await document.promise;
    expect(loaded.numPages).toBe(1);
    const text = (await (await loaded.getPage(1)).getTextContent()).items
      .flatMap(item => 'str' in item ? [item.str] : []).join(' ');
    expect(text).toContain('Conseil sans scan.');
  } finally { await document.destroy(); }
});

it('puts a paginated rubric before the scan without duplicating annotations', async () => {
  const blob = createCopyAnnotationPdf({
    assignmentTitle: 'Exercice', studentLabel: 'Copie fictive', score: 2, maximum: 3, finalized: true,
    appreciation: 'Appréciation conservée.', images: [image],
    annotations: [{ id: 'one', status: 'accepted', message: 'Conseil en marge.', placement: { pageNumber: 1, x: 100, y: 100 } }],
    rubricRows: [
      { label: 'Question principale', awarded: 2, maximum: 3, explanation: 'Un résultat correct.' },
      { label: 'Sous-question évaluée', awarded: 0, maximum: 1, explanation: 'Aucun point.', subcriterion: true },
      { label: 'Sous-question non évaluée', awarded: null, maximum: 1, subcriterion: true },
      { label: 'Long raisonnement', awarded: 2, maximum: 2, explanation: `${'Développement détaillé propre à cet exercice. '.repeat(130)}FIN-DU-RAISONNEMENT` },
    ],
  });
  const document = getDocument({ data: new Uint8Array(await blob.arrayBuffer()), useSystemFonts: true });
  try {
    const loaded = await document.promise;
    const pages = await Promise.all(Array.from({ length: loaded.numPages }, async (_, index) =>
      (await (await loaded.getPage(index + 1)).getTextContent()).items
        .flatMap(item => 'str' in item ? [item.str] : []).join(' ')));
    expect(pages.length).toBeGreaterThan(2);
    expect(pages[0]).toContain('Note validée : 2 / 3');
    expect(pages[0]).toContain('Correction détaillée');
    expect(pages[0]).toContain('Barème détaillé');
    expect(pages[0]).toContain('Question / sous-question');
    expect(pages[0]).toContain('Note non renseignée.');
    expect(pages[0]).toContain('Aucun point.');
    expect(pages[0]).toContain('Sous-question évaluée');
    expect(pages[0]).toContain('0 / 1');
    expect(pages[0]).toContain('Sous-question non évaluée');
    expect(pages.slice(1, -1).every(page => page.includes('Barème détaillé · suite'))).toBe(true);
    expect(pages.slice(0, -1).join(' ')).toContain('FIN-DU-RAISONNEMENT');
    expect(pages.slice(0, -1).join(' ')).not.toContain('Conseil en marge.');
    expect(pages.at(-1)).toContain('Copie · page 1 / 1');
    expect(pages.at(-1)).toContain('Conseil en marge.');
  } finally { await document.destroy(); }
});
