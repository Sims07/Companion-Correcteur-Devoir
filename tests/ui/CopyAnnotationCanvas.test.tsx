import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { CopyAnnotationCanvas } from '../../src/correction/ui/components/CopyAnnotationCanvas.tsx';

describe('copy annotation layout', () => {
  it('keeps only the numbered pin on the scan and renders the whole comment in a separate margin', () => {
    const html = renderToStaticMarkup(<CopyAnnotationCanvas
      pageNumber={2} annotations={[{ id: 'membrane', number: 1, message: 'Préciser la membrane.', x: 250, y: 600 }]}
    ><img src="data:image/png;base64,aGVsbG8=" alt="Original" /></CopyAnnotationCanvas>);
    const [image, margin] = html.split('<aside');
    expect(image).toContain('aria-label="Annotation 1 : Préciser la membrane."');
    expect(image).toContain('left:25%;top:60%');
    expect(image).toContain('data:image/png;base64,aGVsbG8=');
    expect(image).not.toContain('copy-margin-note-message');
    expect(margin).toContain('aria-label="Annotations de la page 2"');
    expect(margin).toContain('class="copy-margin-note-message">Préciser la membrane.</span>');
  });

  it('orders notes from top to bottom and keeps their original references, tones and suggestion state', () => {
    const html = renderToStaticMarkup(<CopyAnnotationCanvas pageNumber={1} annotations={[
      { id: 'n', number: 2, message: 'Titre < à revoir', x: 900, y: 500, suggested: true, tone: 'improvement' },
      { id: 'p', number: 1, message: 'Très bien', x: 100, y: 100, tone: 'positive' },
    ]}><img src="page.png" alt="Copie" /></CopyAnnotationCanvas>);
    const [, margin] = html.split('<aside');
    expect(margin).toContain('copy-margin-note is-suggested');
    expect(margin).toContain('aria-label="Réussite">✓ ');
    expect(margin).toContain('aria-label="À améliorer">! ');
    expect(margin.indexOf('Très bien')).toBeLessThan(margin.indexOf('Titre &lt; à revoir'));
    expect(html).toContain('left:90%;top:50%');
  });

  it('does not reserve a margin for a page without comments and keeps the optional placement target', () => {
    const html = renderToStaticMarkup(<CopyAnnotationCanvas
      pageNumber={1} annotations={[]} onPlace={vi.fn()}
    ><img src="page.png" alt="Copie" /></CopyAnnotationCanvas>);
    expect(html).toContain('Placer l’annotation sur la page 1');
    expect(html).not.toContain('copy-annotation-margin');
  });
});
