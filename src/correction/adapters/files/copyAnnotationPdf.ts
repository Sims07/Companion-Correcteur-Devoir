import { jsPDF } from 'jspdf';
import type { CopyAnnotationPdfInput } from '../../ports/correctionWorkspace.ts';
import { isCopyAnnotationPlacement, copyAnnotationToneLabel } from '../../domain/copyAnnotationFeature.ts';

export function createCopyAnnotationPdf(input: CopyAnnotationPdfInput): Blob {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const margin = 15;
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const width = pageWidth - margin * 2;
  const lineHeight = 6;
  const annotationMarginWidth = 62;
  const annotationMarginGap = 9;
  const noteColor = (tone: string | undefined): [number, number, number] => tone === 'positive' ? [39, 118, 75]
    : tone === 'improvement' ? [179, 49, 54] : [75, 85, 99];
  const notes = input.annotations.flatMap((annotation, index) => annotation.status === 'accepted'
    ? [{ ...annotation, number: index + 1, placement: isCopyAnnotationPlacement(annotation.placement)
      && annotation.placement.pageNumber <= input.images.length ? annotation.placement : undefined }]
    : []);

  let y = margin;
  const section = (title: string) => {
    if (y + 2 * lineHeight > pageHeight - margin) {
      pdf.addPage();
      y = margin;
    }
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(14);
    pdf.text(title, margin, y);
    y += lineHeight + 3;
  };
  const paragraph = (text: string) => {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(11);
    for (const line of pdf.splitTextToSize(text, width) as string[]) {
      if (y > pageHeight - margin) {
        pdf.addPage();
        y = margin;
      }
      pdf.text(line, margin, y);
      y += lineHeight;
    }
    y += 3;
  };

  section('Correction de la copie');
  paragraph([input.assignmentTitle, input.studentLabel].filter(Boolean).join(' · '));
  const format = (value: number) => value.toLocaleString('fr-FR', { maximumFractionDigits: 2, useGrouping: false });
  paragraph(`${input.finalized ? 'Note validée' : 'Note provisoire'} : ${format(input.score)} / ${format(input.maximum)}`);
  if (input.appreciation.trim()) {
    section('Appréciation générale');
    paragraph(input.appreciation.trim());
  }
  if (notes.length) {
    section('Annotations');
    for (const note of notes) paragraph(`${note.number}. ${note.tone ? copyAnnotationToneLabel(note.tone) + ' · ' : ''}${note.placement ? `Page ${note.placement.pageNumber} · ` : ''}${note.message}`);
  }

  input.images.forEach((image, index) => {
    const number = index + 1;
    const pageNotes = notes.flatMap((note) => note.placement?.pageNumber === number ? [{ ...note, placement: note.placement }] : [])
      .sort((a, b) => a.placement.y - b.placement.y || a.placement.x - b.placement.x || a.number - b.number);
    // Widen annotated sheets instead of shrinking the original scan.
    if (pageNotes.length) pdf.addPage([pageWidth + annotationMarginWidth, pageHeight], 'portrait');
    else pdf.addPage('a4', 'portrait');
    const data = `data:${image.mimeType};base64,${image.base64}`;
    const dimensions = pdf.getImageProperties(data);
    const imageTop = margin + 8;
    const scale = Math.min(width / dimensions.width, (pageHeight - margin - imageTop) / dimensions.height);
    const imageWidth = dimensions.width * scale;
    const imageHeight = dimensions.height * scale;
    const left = (pageWidth - imageWidth) / 2;
    pdf.setFontSize(11);
    pdf.setTextColor(0);
    pdf.text(`Copie · page ${number} / ${input.images.length}`, margin, margin);
    pdf.addImage(data, dimensions.fileType, left, imageTop, imageWidth, imageHeight, undefined, 'FAST');

    for (const note of pageNotes) {
      const point = note.placement;
      const x = left + imageWidth * point.x / 1000;
      const pinY = imageTop + imageHeight * point.y / 1000;
      pdf.setFillColor(255, 255, 255);
      const color = noteColor(note.tone);
      pdf.setDrawColor(...color);
      pdf.setTextColor(...color);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8);
      pdf.circle(x, pinY, 2.5, 'FD');
      pdf.text(String(note.number), x, pinY, { align: 'center', baseline: 'middle' });
    }

    if (pageNotes.length) {
      const noteX = pageWidth - margin + annotationMarginGap;
      const noteWidth = annotationMarginWidth - annotationMarginGap;
      let noteY = imageTop + 1;
      pdf.setDrawColor(210);
      pdf.setLineWidth(0.2);
      pdf.line(noteX - 4, imageTop - 2, noteX - 4, pageHeight - margin);
      pdf.setTextColor(0);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(10);
      pdf.text('Annotations', noteX, noteY);
      noteY += 7;
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9);
      const noteLineHeight = 4;
      for (const note of pageNotes) {
        const symbol = note.tone === 'positive' ? '+ ' : note.tone === 'improvement' ? '! ' : '';
        const lines = pdf.splitTextToSize(`${note.number}. ${symbol}${note.message}`, noteWidth) as string[];
        if (noteY + lines.length * noteLineHeight > pageHeight - margin - 10) {
          pdf.setTextColor(0);
          pdf.text('Suite : voir les annotations', noteX, noteY);
          pdf.text('en début de document.', noteX, noteY + noteLineHeight);
          break;
        }
        pdf.setTextColor(...noteColor(note.tone));
        for (const line of lines) {
          pdf.text(line, noteX, noteY);
          noteY += noteLineHeight;
        }
        noteY += 3;
      }
    }
  });
  return pdf.output('blob');
}
