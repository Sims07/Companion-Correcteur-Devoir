import { strToU8, zipSync } from 'fflate';

const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg = 'http://schemas.openxmlformats.org/package/2006/relationships';
const row = (n: number, values: Record<string, string | number>) => `<row r="${n}">${Object.entries(values).map(([col, value]) => typeof value === 'number'
  ? `<c r="${col}${n}"><v>${value}</v></c>` : `<c r="${col}${n}" t="inlineStr"><is><t>${value}</t></is></c>`).join('')}</row>`;
const sheet = (label: string, recorded: boolean) => `<worksheet xmlns="${main}"><sheetData>
  ${row(1, { A: 'Épreuve fictive' })}
  ${row(4, { B: 'N° étudiant :', C: recorded ? 'Identité fictive non importée' : '' })}
  ${row(7, { A: 'N°', B: 'Partie / critère', C: 'Éléments attendus', D: 'Barème', E: 'Points obtenus', F: 'Observations' })}
  ${row(8, { A: 'Introduction', C: 'Situer brièvement le sujet', D: '/ 1 pt' })}
  ${row(9, { A: label, D: '/ 1,5 pts' })}
  ${row(10, { A: 1, B: 'Méthode', C: 'Énoncer les étapes', D: 1, E: 0 })}
  ${row(11, { A: 2, C: 'Justifier les résultats', D: 0.75, E: 0, F: 'Commentaire fictif non importé' })}
  ${row(12, { A: 3, C: 'Indication sans points' })}
  ${row(13, { B: 'Rédaction', C: 'Respecter une structure claire', D: '/ 1 pt' })}
  ${row(14, { A: 1, B: 'Rédaction', C: 'Expliquer chaque réponse', D: 1 })}
  ${row(16, { A: 'TOTAL PAR PARTIE' })}
  ${row(17, { A: 'Synthèse des premiers résultats', D: 1.5 })}
  ${row(18, { A: 'NOTE FINALE', D: 3.5 })}
</sheetData><mergeCells><mergeCell ref="A9:C9"/><mergeCell ref="B10:B12"/></mergeCells></worksheet>`;

export function detailedRubricXlsx({ namedModel = true, different = true } = {}) {
  const sheets = [namedModel ? 'Copie remplie' : 'Grille A', namedModel ? 'Barème détaillé' : 'Grille B'];
  return zipSync(Object.fromEntries(Object.entries({
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    'xl/workbook.xml': `<workbook xmlns="${main}" xmlns:r="${office}"><sheets>${sheets.map((name, i) => `<sheet name="${name}" sheetId="${i+1}" r:id="r${i+1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${pkg}"><Relationship Id="r1" Type="${office}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Type="${office}/worksheet" Target="worksheets/sheet2.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': sheet(different ? 'Partie d’une autre feuille' : 'Analyse', true),
    'xl/worksheets/sheet2.xml': sheet('Analyse', false),
  }).map(([path, body]) => [path, strToU8(body)])));
}
