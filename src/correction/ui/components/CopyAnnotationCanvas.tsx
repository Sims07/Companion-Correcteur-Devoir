import type { MouseEvent, ReactNode } from 'react';
import { placementFromPageClick, copyAnnotationToneLabel, type CopyAnnotationTone, type CopyAnnotationPlacement } from '../../domain/copyAnnotationFeature.ts';
import './CopyAnnotationCanvas.css';
import './CopyAnnotationHandwriting.css';

export interface CopyAnnotationView {
  id: string;
  number: number;
  message: string;
  x?: number;
  y?: number;
  general?: boolean;
  suggested?: boolean;
  tone?: CopyAnnotationTone;
}

export function CopyAnnotationCanvas({
  children, pageNumber, annotations, onPlace, onAnnotationClick,
}: {
  children: ReactNode;
  pageNumber: number;
  annotations: readonly CopyAnnotationView[];
  onPlace?: (placement: CopyAnnotationPlacement) => void;
  onAnnotationClick?: (id: string) => void;
}) {
  const handlePlace = (event: MouseEvent<HTMLButtonElement>) => {
    if (!onPlace) return;
    // Keyboard activation has no pointer position. Use the page center.
    const rect = event.currentTarget.getBoundingClientRect();
    const placement = event.detail === 0
      ? { pageNumber, x: 500, y: 500 }
      : placementFromPageClick(pageNumber, event.clientX, event.clientY, rect);
    if (placement) onPlace(placement);
  };
  const openAnnotation = (id: string) => {
    if (onAnnotationClick) onAnnotationClick(id);
    else document.getElementById(`copy-annotation-${id}`)?.focus();
  };
  const pageNotes = [...annotations].sort((a, b) => (Number(a.general ?? false) - Number(b.general ?? false))
    || (a.y ?? Infinity) - (b.y ?? Infinity) || (a.x ?? Infinity) - (b.x ?? Infinity) || a.number - b.number);
  return <div className="copy-annotation-layout">
    <div className="copy-annotation-image">
      <div className="copy-annotation-canvas">
        {children}
        {pageNotes.flatMap((annotation) => typeof annotation.x === 'number' && typeof annotation.y === 'number' ? [<button type="button"
          key={annotation.id}
          className={annotation.suggested ? 'copy-inline-annotation is-suggested' : 'copy-inline-annotation'}
          data-tone={annotation.tone}
          title={annotation.message}
          aria-label={`Annotation ${annotation.number} : ${annotation.tone ? copyAnnotationToneLabel(annotation.tone) + ' · ' : ''}${annotation.message}`}
          style={{ left: `${annotation.x / 10}%`, top: `${annotation.y / 10}%` }}
          onClick={() => openAnnotation(annotation.id)}
        ><span aria-hidden="true">{annotation.number}</span></button>] : [])}
        {onPlace && <button type="button"
          className="copy-annotation-placement-target"
          aria-label={`Placer l’annotation sur la page ${pageNumber}`}
          title="Cliquez sur l’emplacement de la remarque. Au clavier, Entrée place le repère au centre."
          onClick={handlePlace}
        />}
      </div>
    </div>
    {pageNotes.length > 0 && <aside className="copy-annotation-margin" aria-label={`Annotations de la page ${pageNumber}`}>
      <p className="copy-annotation-margin-heading">Annotations</p>
      <ol>
        {pageNotes.map((annotation) => <li key={annotation.id}>
          <button type="button" className={annotation.suggested ? 'copy-margin-note is-suggested' : 'copy-margin-note'}
            data-tone={annotation.tone}
            onClick={() => openAnnotation(annotation.id)}>
            <span className="copy-margin-note-number">{annotation.number}</span>
            <span className="copy-margin-note-message">
              {annotation.tone && <span className="copy-margin-note-symbol" aria-label={copyAnnotationToneLabel(annotation.tone)}>{annotation.tone === 'positive' ? '✓ ' : annotation.tone === 'improvement' ? '! ' : ''}</span>}
              {annotation.general && <strong>Remarque générale : </strong>}{annotation.message}
            </span>
          </button>
        </li>)}
      </ol>
    </aside>}
  </div>;
}
