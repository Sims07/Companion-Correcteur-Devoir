import { jsPDF } from 'jspdf';
import type { CopyAnnotationPdfInput } from '../../ports/correctionWorkspace.ts';
import { resolveCopyAnnotationDisplay, copyAnnotationToneLabel } from '../../domain/copyAnnotationFeature.ts';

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
  const notes = input.annotations.flatMap((annotation, index) => !annotation.excludedFromPdf
    ? [{ ...annotation, number: index + 1,
      display: resolveCopyAnnotationDisplay(annotation, input.images.length, input.annotationCriterionPages) }]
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

  const navy = [24, 50, 77] as const;
  const teal = [10, 106, 103] as const;
  pdf.setFillColor(...teal);
  pdf.rect(margin, y, 18, 1.4, 'F');
  y += 11;
  pdf.setTextColor(...navy);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(22);
  pdf.text('Correction détaillée', margin, y);
  y += 8;
  paragraph([input.assignmentTitle, input.studentLabel].filter(Boolean).join(' · '));
  const format = (value: number) => value.toLocaleString('fr-FR', { maximumFractionDigits: 3, useGrouping: false });
  if (y + 15 > pageHeight - margin) {
    pdf.addPage();
    y = margin;
  }
  pdf.setFillColor(224, 245, 240);
  pdf.roundedRect(margin, y, width, 13, 2, 2, 'F');
  pdf.setTextColor(...teal);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(13);
  pdf.text(`${input.finalized ? 'Note validée' : 'Note provisoire'} : ${format(input.score)} / ${format(input.maximum)}`, margin + 4, y + 8);
  y += 22;
  pdf.setTextColor(...navy);
  if (input.bonusSummary) {
    section("Barème du carnet avec bonus");
    paragraph(input.bonusSummary);
  }
  if (input.appreciation.trim()) {
    section('Appréciation générale');
    paragraph(input.appreciation.trim());
  }
  if (input.rubricRows?.length) {
    const secondary = [75, 85, 99] as const;
    const scoreColumn = margin + 59;
    const reasonColumn = margin + 91;
    const detailLineHeight = 4.6;
    const rowInset = 3;
    const bottom = pageHeight - margin;
    const header = (continuation: boolean) => {
      if (continuation) {
        pdf.addPage('a4', 'portrait');
        y = margin;
      }
      pdf.setTextColor(...navy);
      section(continuation ? 'Barème détaillé · suite' : 'Barème détaillé');
      pdf.setFillColor(...navy);
      pdf.rect(margin, y, width, 9, 'F');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9);
      pdf.setTextColor(255);
      pdf.text('Question / sous-question', margin + rowInset, y + 6);
      pdf.text('Points / max.', scoreColumn + rowInset, y + 6);
      pdf.text('Justification', reasonColumn + rowInset, y + 6);
      y += 9;
    };
    if (y + 36 > bottom) {
      pdf.addPage('a4', 'portrait');
      y = margin;
    }
    header(false);
    for (const row of input.rubricRows) {
      pdf.setFontSize(10);
      pdf.setFont('helvetica', row.subcriterion ? 'normal' : 'bold');
      const indent = row.subcriterion ? 5 : 0;
      const label = pdf.splitTextToSize(row.label, scoreColumn - margin - rowInset * 2 - indent) as string[];
      pdf.setFont('helvetica', 'normal');
      const explanation = pdf.splitTextToSize(row.explanation || (row.awarded === null ? 'Note non renseignée.' : 'Justification non renseignée.'), pageWidth - margin - reasonColumn - rowInset * 2) as string[];
      const lineCount = Math.max(label.length, explanation.length);
      const fullHeight = lineCount * detailLineHeight + rowInset * 2;
      if (fullHeight <= pageHeight - margin * 2 - 25 && y + fullHeight > bottom) header(true);
      for (let offset = 0; offset < lineCount;) {
        if (y + detailLineHeight + rowInset * 2 > bottom) header(true);
        const count = Math.min(lineCount - offset, Math.floor((bottom - y - rowInset * 2) / detailLineHeight));
        const height = count * detailLineHeight + rowInset * 2;
        if (row.subcriterion) {
          pdf.setFillColor(187, 217, 224);
          pdf.rect(margin + 3, y, 0.6, height, 'F');
        } else {
          pdf.setFillColor(233, 241, 250);
          pdf.rect(margin, y, width, height, 'F');
          pdf.setFillColor(54, 103, 163);
          pdf.rect(margin, y, 1.2, height, 'F');
        }
        pdf.setDrawColor(225, 228, 233);
        pdf.setLineWidth(0.18);
        pdf.line(margin, y + height, margin + width, y + height);
        pdf.setFontSize(10);
        pdf.setFont('helvetica', row.subcriterion ? 'normal' : 'bold');
        const [red, green, blue] = row.subcriterion ? secondary : navy;
        pdf.setTextColor(red, green, blue);
        for (let line = 0; line < count; line += 1) {
          const item = label[offset + line];
          if (item) pdf.text(item, margin + rowInset + indent, y + rowInset + 3 + line * detailLineHeight);
        }
        pdf.setFont('helvetica', 'bold');
        pdf.setTextColor(...teal);
        if (offset === 0) pdf.text(`${row.awarded === null ? '—' : format(row.awarded)} / ${format(row.maximum)}`, scoreColumn + rowInset, y + rowInset + 3);
        pdf.setFont('helvetica', 'normal');
        pdf.setTextColor(...secondary);
        for (let line = 0; line < count; line += 1) {
          const item = explanation[offset + line];
          if (item) pdf.text(item, reasonColumn + rowInset, y + rowInset + 3 + line * detailLineHeight);
        }
        y += height;
        offset += count;
      }
    }
    y += 8;
  }
  pdf.setTextColor(0);
  // On scanned copies, the margin is the only place for remarks in the PDF.
  if (!input.images.length && notes.length) {
    section('Annotations');
    for (const note of notes) paragraph(`${note.number}. ${note.tone ? copyAnnotationToneLabel(note.tone) + ' · ' : ''}${note.message}`);
  }

  input.images.forEach((image, index) => {
    const number = index + 1;
    const pageNotes = notes.flatMap((note) => note.display?.pageNumber === number ? [{ ...note, display: note.display }] : [])
      .sort((a, b) => Number(a.display.general ?? false) - Number(b.display.general ?? false)
        || (a.display.placement?.y ?? Infinity) - (b.display.placement?.y ?? Infinity) || a.number - b.number);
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
      const point = note.display.placement;
      if (!point) continue;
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
      const marginHeadingY = imageTop + 1;
      let noteY = marginHeadingY + 7;
      pdf.setDrawColor(210);
      pdf.setLineWidth(0.2);
      pdf.line(noteX - 4, imageTop - 2, noteX - 4, pageHeight - margin);
      pdf.setTextColor(0);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(10);
      pdf.text('Annotations', noteX, marginHeadingY);
      const noteLineHeight = 4;
      const bottom = pageHeight - margin;
      const marginBottom = bottom - 10;
      let continuation = false;
      const addContinuation = () => {
        pdf.addPage('a4', 'portrait');
        continuation = true;
        noteY = margin + 9;
        pdf.setTextColor(0);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(11);
        pdf.text(`Annotations de la page ${number} · suite`, margin, margin);
      };
      for (const note of pageNotes) {
        const symbol = note.tone === 'positive' ? '+ ' : note.tone === 'improvement' ? '! ' : '';
        const text = `${note.number}. ${symbol}${note.display.general ? 'Remarque générale : ' : ''}${note.message}`;
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(9);
        let lines = pdf.splitTextToSize(text, continuation ? width : noteWidth) as string[];
        if (!continuation && noteY + (lines.length - 1) * noteLineHeight > marginBottom) {
          pdf.setTextColor(0);
          pdf.text('Annotations : suite', noteX, marginBottom + noteLineHeight);
          pdf.text('sur la page suivante.', noteX, marginBottom + 2 * noteLineHeight);
          addContinuation();
          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(9);
          lines = pdf.splitTextToSize(text, width) as string[];
        }
        for (const line of lines) {
          if (continuation && noteY > bottom) addContinuation();
          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(9);
          pdf.setTextColor(...noteColor(note.tone));
          pdf.text(line, continuation ? margin : noteX, noteY);
          noteY += noteLineHeight;
        }
        noteY += 3;
      }
    }
  });
  return pdf.output('blob');
}
