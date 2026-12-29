import { useLayoutEffect, useId, useRef, type ReactNode } from 'react';
import { Button } from './Button.tsx';

export interface DialogProps {
  title: string;
  children: ReactNode;
  onClose?: () => void;
  subtitle?: string;
  accessibleName?: string;
  closeLabel?: string;
  actions?: ReactNode;
  size?: 'compact' | 'wide' | 'viewer' | 'drawer';
  dismissible?: boolean;
  className?: string;
}

/** Native modal semantics: focus containment, Escape and focus restoration are managed by the browser. */
export function Dialog({
  title, children, onClose, subtitle, accessibleName, closeLabel = 'Fermer la fenêtre',
  actions, size = 'compact', dismissible = true, className,
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const headingId = useId();

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const previousFocus = document.activeElement;
    if (!dialog.open) dialog.showModal();
    const surface = dialog.querySelector<HTMLElement>('.ds-dialog__surface')!;
    const header = surface.querySelector<HTMLElement>('.ds-dialog__header')!;
    const body = surface.querySelector<HTMLElement>('.ds-dialog__body')!;
    const footer = surface.querySelector<HTMLElement>('.ds-dialog__footer');
    // Give the native top-layer dialog and its flex surface definite pixel heights.
    // Older WKWebView can collapse an otherwise open modal when intrinsic sizing,
    // percentage heights and dynamic viewport units interact. Never rely on them.
    let frame = 0;
    const measure = () => {
      const viewport = Math.max(1, window.innerHeight || document.documentElement.clientHeight);
      const full = size === 'drawer' || (size === 'viewer' && window.innerWidth <= 600);
      const limit = full ? viewport : Math.max(1, viewport - 32);
      const border = parseFloat(getComputedStyle(dialog).borderTopWidth) + parseFloat(getComputedStyle(dialog).borderBottomWidth) || 0;
      const scrollTop = body.scrollTop;
      dialog.style.removeProperty('--ds-dialog-height');
      dialog.style.removeProperty('--ds-dialog-surface-height');
      const preferred = size === 'drawer' ? viewport : size === 'viewer'
        ? (full ? viewport : Math.min(viewport * .94, 950))
        : Math.max(160, Math.max(header.scrollHeight, header.offsetHeight) + body.scrollHeight + (footer ? Math.max(footer.scrollHeight, footer.offsetHeight) : 0) + border);
      const height = Math.min(limit, Math.ceil(preferred));
      dialog.style.setProperty('--ds-dialog-height', height + 'px');
      dialog.style.setProperty('--ds-dialog-surface-height', Math.max(1, height - border) + 'px');
      body.scrollTop = scrollTop;
    };
    const scheduleMeasure = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => { frame = 0; measure(); });
    };
    measure();
    window.addEventListener('resize', scheduleMeasure);
    // Dynamic errors/fields and loaded content must not leave the panel clipped.
    const mutations = new MutationObserver(scheduleMeasure);
    mutations.observe(surface, { subtree: true, childList: true, characterData: true });
    const resize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(scheduleMeasure);
    resize?.observe(header);
    if (footer) resize?.observe(footer);
    for (const child of body.children) resize?.observe(child);
    return () => {
      mutations.disconnect();
      resize?.disconnect();
      window.removeEventListener('resize', scheduleMeasure);
      if (frame) window.cancelAnimationFrame(frame);
      if (dialog.open) dialog.close();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, [size]);

  return (
    <dialog
      ref={ref}
      className={['ds-dialog', 'ds-dialog--' + size, className].filter(Boolean).join(' ')}
      aria-label={accessibleName}
      aria-labelledby={accessibleName ? undefined : headingId}
      onCancel={(event) => {
        if (!dismissible) { event.preventDefault(); return; }
        onClose?.();
      }}
      onClick={(event) => {
        if (dismissible && event.target === event.currentTarget) onClose?.();
      }}
    >
      <div className="ds-dialog__surface">
        <header className="ds-dialog__header">
          <div className="ds-dialog__heading">
            <h2 id={headingId}>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          {dismissible && <Button variant="secondary" className="ds-dialog__close" aria-label={closeLabel} onClick={onClose}>×</Button>}
        </header>
        <div className="ds-dialog__body">{children}</div>
        {actions && <footer className="ds-dialog__footer">{actions}</footer>}
      </div>
    </dialog>
  );
}
