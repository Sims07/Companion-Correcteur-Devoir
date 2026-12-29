// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { Dialog } from '../../src/shared/ui/design-system/components/Dialog.tsx';

describe('shared modal dialog', () => {
  it('labels the native dialog and gives teachers an explicit dismissal action', () => {
    const html = renderToStaticMarkup(createElement(Dialog, {
      title: 'Retirer cette copie ?', subtitle: 'Copie de biologie', onClose: () => undefined,
      children: createElement('p', null, 'Deux pages seront supprimées.'),
    }));
    expect(html).toContain('<dialog');
    expect(html).toContain('aria-labelledby=');
    expect(html).toContain('ds-dialog--compact');
    expect(html).toContain('Retirer cette copie ?');
    expect(html).toContain('aria-label="Fermer la fenêtre"');
    expect(html).toContain('ds-button--secondary');
  });

  it('keeps non-dismissible annotation review separate from ordinary confirmations', () => {
    const html = renderToStaticMarkup(createElement(Dialog, {
      title: 'Vérifier les annotations incertaines', dismissible: false, size: 'wide',
      children: createElement('p', null, 'Confirmez les marques du professeur.'),
    }));
    expect(html).toContain('ds-dialog--wide');
    expect(html).not.toContain('aria-label="Fermer la fenêtre"');
    expect(html).toContain('Vérifier les annotations incertaines');
  });

  it('preserves the accessible page viewer name', () => {
    const html = renderToStaticMarkup(createElement(Dialog, {
      title: 'Page 1 / 2', accessibleName: 'Visualiseur de la page 1', size: 'viewer',
      children: createElement('img', { src: 'data:image/png;base64,a', alt: 'Page 1 agrandie' }),
    }));
    expect(html).toContain('aria-label="Visualiseur de la page 1"');
    expect(html).toContain('ds-dialog--viewer');
  });
  it('uses the shared drawer variant rather than a business-specific height', () => {
    const html = renderToStaticMarkup(createElement(Dialog, {
      title: 'Nouvelle correction', size: 'drawer', onClose: () => undefined,
      children: createElement('input', { type: 'text' }),
    }));
    expect(html).toContain('ds-dialog--drawer');
    expect(html).toContain('ds-dialog__surface');
  });

  it.each(['compact', 'wide', 'drawer', 'viewer'] as const)('sets a definite positive pixel height for %s even with collapsed intrinsic measurements', async size => {
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const oldHeight = window.innerHeight;
    const oldWidth = window.innerWidth;
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 560 });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1152 });
    const restoreHeight = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(0);
    try {
      await act(async () => root.render(createElement(Dialog, {
        title: 'Fenêtre', size, children: createElement('p', null, 'Contenu'),
      })));
      const dialog = host.querySelector('dialog')!;
      expect(dialog.open).toBe(true);
      const height = parseFloat(dialog.style.getPropertyValue('--ds-dialog-height'));
      const surface = parseFloat(dialog.style.getPropertyValue('--ds-dialog-surface-height'));
      expect(height).toBe(size === 'drawer' ? 560 : size === 'viewer' ? 527 : 160);
      expect(surface).toBeGreaterThan(100);
      expect(surface).toBeLessThanOrEqual(height);
    } finally {
      await act(async () => root.unmount());
      restoreHeight.mockRestore();
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: oldHeight });
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: oldWidth });
      host.remove();
    }
  });

});
