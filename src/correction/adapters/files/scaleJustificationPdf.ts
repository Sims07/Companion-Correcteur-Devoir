import { jsPDF } from 'jspdf';
import { justificationTotal, scaleHasIndividualBonus } from '../../domain/scaleJustification.ts';
import type { ScalePdfInput } from '../../ports/scaleJustification.ts';

const fmt = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 4, useGrouping: false }).format;

export function createScaleJustificationPdf({ title, snapshot, copies, mode, comparison }: ScalePdfInput): Blob {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const margin = 15, width = 180, bottom = 278, line = 5;
  const navy = [24, 50, 77] as const;
  const teal = [10, 106, 103] as const;
  const beforeLabel = comparison === 'initial-final' ? 'Initial' : comparison === 'earliest-final' ? 'Premier état' : 'Avant';
  const afterLabel = comparison ? 'Final' : 'Après';
  const date = new Date(snapshot.date).toLocaleString('fr-FR');
  let y = margin, started = false, student = '';
  const column = [margin, 119, 157];
  const text = (value: string, x: number, at: number) => pdf.text(value, x, at);
  function paragraph(value: string) {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(10);
    for (const part of pdf.splitTextToSize(value, width) as string[]) {
      text(part, margin, y);
      y += line;
    }
  }
  function tableHeader() {
    pdf.setFillColor(...navy);
    pdf.rect(margin, y, width, 9, 'F');
    pdf.setTextColor(255);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    ['Question / sous-question', beforeLabel, afterLabel].forEach((value,i) => text(value, column[i] + 3, y + 6));
    y += 9;
    pdf.setTextColor(...navy);
  }
  function page(continuation = false) {
    if (started) pdf.addPage();
    started = true;
    y = margin;
    pdf.setTextColor(...teal);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(18);
    text(mode === 'rubric' ? 'Modification du barème' : 'Justificatif de note', margin, y + 5);
    y += 13;
    pdf.setTextColor(...navy);
    paragraph(title);
    if (student) paragraph('Copie : ' + student);
    paragraph((comparison ? 'Dernier ajustement validé le ' : 'Ajustement validé le ') + date + (continuation ? ' · suite' : ''));
    if (!continuation) {
      paragraph('Barème ' + beforeLabel.toLowerCase() + ' : ' + fmt(snapshot.before.maximum) + ' pts · ' + afterLabel.toLowerCase() + ' : ' + fmt(snapshot.after.maximum) + ' pts.');
      if (comparison === 'earliest-final') paragraph('Historique initial indisponible : comparaison du premier état comparable conservé au dernier barème validé.');
      if (comparison === 'initial-final') paragraph('Comparaison cumulative du barème initial au dernier barème validé, tous ajustements compris.');
      const bonus = (side: 'before' | 'after') => {
        const parts = [];
        if (snapshot.questions.some(q => side === 'before' ? q.bonusBefore : q.bonusAfter)) {
          parts.push(snapshot[side].capped ? 'bonus, note plafonnée au barème' : 'bonus, dépassement du barème autorisé');
        }
        if (scaleHasIndividualBonus(snapshot[side])) parts.push('bonus individuel (note plafonnée au barème)');
        return parts.length ? parts.join(', ') : 'sans bonus';
      };
      paragraph(beforeLabel + ' : ' + bonus('before') + ' ; ' + afterLabel.toLowerCase() + ' : ' + bonus('after') + '.');
      paragraph(mode === 'rubric' ? 'Le tableau compare les maximums et les éventuels bonus.'
        : 'Les points sont ceux enregistrés aux deux états comparés. Les notes non saisies sont indiquées par un tiret.');
    }
    y += 3;
    tableHeader();
  }
  function row(label: string, before: string, after: string, emphasize = false) {
    pdf.setFont('helvetica', emphasize ? 'bold' : 'normal');
    pdf.setFontSize(10);
    const lines = [label, before, after].map((value, i) => pdf.splitTextToSize(value, (i === 0 ? 104 : 38) - 6) as string[]);
    const height = Math.max(...lines.map(parts => parts.length)) * line + 4;
    if (y + height > bottom) page(true);
    pdf.setFont('helvetica', emphasize ? 'bold' : 'normal');
    pdf.setFontSize(10);
    if (emphasize) { pdf.setFillColor(224, 245, 240); pdf.rect(margin, y, width, height, 'F'); }
    lines.forEach((parts,i) => parts.forEach((part,j) => text(part, column[i] + 3, y + 5 + j * line)));
    y += height;
    pdf.setDrawColor(215, 222, 229);
    pdf.line(margin, y, margin + width, y);
  }
  const max = (value: number, bonus: boolean) => fmt(value) + (bonus ? ' bonus' : '');
  const personalMaximum = (side: 'before' | 'after') => {
    const scale = snapshot[side];
    if (!scaleHasIndividualBonus(scale)) return '—';
    return scale.individualBonusMax === undefined ? 'Sans maximum' : fmt(scale.individualBonusMax);
  };
  if (mode === 'rubric') {
    page();
    snapshot.questions.forEach(q => row(q.label, max(q.before, q.bonusBefore), max(q.after, q.bonusAfter),
      q.before !== q.after || q.bonusBefore !== q.bonusAfter));
    if (scaleHasIndividualBonus(snapshot.before) || scaleHasIndividualBonus(snapshot.after)) {
      row('Bonus professeur (hors barème)', personalMaximum('before'), personalMaximum('after'));
    }
    row('Barème hors bonus', fmt(snapshot.before.maximum), fmt(snapshot.after.maximum), true);
  } else {
    const byId = new Map(snapshot.copies.map(copy => [copy.id, copy]));
    for (const copy of copies) {
      const record = byId.get(copy.id);
      if (!record) continue;
      student = copy.label;
      page();
      const mark = (value: number | null, maximum: number, bonus: boolean) =>
        (value === null ? '—' : fmt(value)) + ' / ' + max(maximum, bonus);
      snapshot.questions.forEach((q,i) => row(q.label, mark(record.before[i],q.before,q.bonusBefore), mark(record.after[i],q.after,q.bonusAfter)));
      if (scaleHasIndividualBonus(snapshot.before) || scaleHasIndividualBonus(snapshot.after)) {
        const personalMark = (side: 'before' | 'after', value: number | undefined) => {
          const scale = snapshot[side];
          if (!scaleHasIndividualBonus(scale)) return '—';
          return scale.individualBonusMax === undefined ? value === undefined ? '—' : fmt(value)
            : mark(value ?? null, scale.individualBonusMax, true);
        };
        row('Bonus professeur', personalMark('before', record.individualBonusBefore), personalMark('after', record.individualBonusAfter));
      }
      const before = justificationTotal(record.before, snapshot.before, record.individualBonusBefore);
      const after = justificationTotal(record.after, snapshot.after, record.individualBonusAfter);
      row('Note à la validation', before ? fmt(before.final) + ' / ' + fmt(snapshot.before.maximum) : 'Incomplète',
        after ? fmt(after.final) + ' / ' + fmt(snapshot.after.maximum) : 'Incomplète', true);
      if ((before && before.raw !== before.final) || (after && after.raw !== after.final)) {
        row('Total avant plafonnement', before ? fmt(before.raw) : '—', after ? fmt(after.raw) : '—');
      }
    }
    if (!started) throw new Error('Aucune copie notée pour cet ajustement.');
  }
  return pdf.output('blob');
}
