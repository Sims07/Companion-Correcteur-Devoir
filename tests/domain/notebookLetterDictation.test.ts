import { describe, expect, it } from 'vitest';
import { notebookVoiceReference } from '../../src/correction/domain/notebookVoiceReference.ts';
import { couldBeBareGDictation, readCompactNotebookScores, readNotebookLetterScores } from '../../src/correction/domain/notebookLetterDictation.ts';
import { addNotebookCopy, applyNotebookCommands, createNotebook, notebookPrompt, parseStoredNotebook } from '../../src/correction/domain/voiceNotebook.ts';
import { resolveNotebookDictation } from '../../src/correction/domain/voiceNotebookAutoApply.ts';

const questions = Array.from({length: 30}, (_, i) => ({
  id: 'rubric-'+i, label: 'Sous-question '+i, maxPoints: 4, numero: i<10 ? '1.'+(i+1) : '2.'+(i-9),
  parent: {id: i<10 ? 'part1' : 'part2',label:'Partie '+(i<10?1:2),numero: i<10?'1':'2'}, subcriterionId:'sub-'+i,
}));
const book = addNotebookCopy(addNotebookCopy(createNotebook('letter-fixture',questions),'a','Camille'),'b','Alix');
const next = (text: string) => applyNotebookCommands(book, {needsClarification:false,commands:readNotebookLetterScores(book,text)});

describe('letter aliases for gradeable rows', () => {
  it('uses the entire leaf order, never group totals or official numbers', () => {
    expect([0,1,25,26,27,51,52,99].map(notebookVoiceReference)).toEqual(['A','B','Z','AA','AB','AZ','BA','CV']);
    const prompt = JSON.parse(notebookPrompt(book,'test'));
    expect(prompt.questions[0]).toMatchObject({numero:'1.1',ligneVocale:'A',id:'rubric-0'});
    expect(prompt.questions[26]).toMatchObject({numero:'2.17',ligneVocale:'AA',id:'rubric-26'});
    expect(book.questions.every(q=>!Object.hasOwn(q,'ligneVocale'))).toBe(true);
    expect(parseStoredNotebook(JSON.parse(JSON.stringify(book)),book.assignmentId)).toEqual(book);
  });
  it('reads a natural line-first list including decimal commas and exact three-place scores', () => {
    const proposal = next('Ligne A, 1,125 point. Ligne B : 2 points ; ligne C, zéro virgule soixante-quinze point et ligne AA, un virgule cent vingt-cinq point.');
    expect(proposal.copies[1].points).toEqual({'rubric-0':1.125,'rubric-1':2,'rubric-2':0.75,'rubric-26':1.125});
    expect(book.copies[1].points).toEqual({});
  });
  it('allows unstated units, exact spoken letters and no punctuation, including a named copy', () => {
    expect(next('Pour Camille, ligne bé deux ligne C zéro virgule zéro cinq ligne A A trois et demi').copies[0].points)
      .toEqual({'rubric-1':2,'rubric-2':0.05,'rubric-26':3.5});
    expect(next('Ligne A un virgule un deux cinq').copies[1].points).toEqual({'rubric-0':1.125});
    expect(next('Ligne A,1,125 ; ligne B, virgule 1, virgule 375').copies[1].points).toEqual({'rubric-0':1.125,'rubric-1':1.375});
  });
  it('accepts explicit score-first references as well', () => {
    expect(next('1,125 point pour la ligne A ; et deux points pour la ligne B.').copies[1].points)
      .toEqual({'rubric-0':1.125,'rubric-1':2});
  });
  it('preserves old numbered dictation and ordinary natural-language interpretation', () => {
    expect(readNotebookLetterScores(book,'2 points pour la question 1.2')).toBeNull();
    expect(readNotebookLetterScores(book,'Finalement deux points')).toBeNull();
  });
  it.each([
    'Ligne A, 1,1255 point', 'Ligne XZ, 2 points', 'Ligne A : -1', 'Ligne A : −1', 'Ligne A 2 points, ligne A 3 points',
    'Ligne A, 2 points, ligne E', 'Ligne A ou B, 2 points', 'Ligne B, 2 ?',
    'Ligne A 2 points pour la question 2', 'Pour Inconnu, ligne A trois',
    'Ligne A 2 points et je passe à Camille', 'ligne FOO 2 points', 'Ligne A 1, ligne B 2 ou 3',
  ])('does not silently write a malformed or ambiguous turn: %s', text => {
    expect(() => readNotebookLetterScores(book,text)).toThrow(/Aucun point modifié/);
    expect(book.copies[1].points).toEqual({});
  });
  it('lets the existing overflow policy skip only an invalid maximum and keep valid marks', () => {
    const result = resolveNotebookDictation(book,{needsClarification:false,commands:readNotebookLetterScores(book,'Ligne A 5 points, ligne B 1,125 point')});
    expect(result.next.copies[1].points).toEqual({'rubric-1':1.125});
    expect(result.rejected[0].questionId).toBe('rubric-0');
  });
});

it.each(['A 0, B 2, C 1,165','A 0 B 2 C 1,165','a zéro bé deux cé un virgule cent soixante-cinq','A : 0 ; B 2 et C 1,165'])('recognizes short explicit grades without units: %s',text=>{
  expect(next(text).copies[1].points).toEqual({'rubric-0':0,'rubric-1':2,'rubric-2':1.165});
});
it('supports explicit ordinal lines, named copies and double letters',()=>{
  expect(next('ligne A 0, ligne 2 3').copies[1].points).toEqual({'rubric-0':0,'rubric-1':3});
  expect(next('Pour Camille, A 0 AA deux').copies[0].points).toEqual({'rubric-0':0,'rubric-26':2});
  expect(next('A un virgule un deux cinq B 0').copies[1].points).toEqual({'rubric-0':1.125,'rubric-1':0});
});
it.each(['Zéro pour les trois premières questions','2 points pour la question 1.2','A à C deux points','Je mets deux points pour la ligne A et zéro ailleurs'])('does not treat a free formulation as a verified short list: %s',text=>{
  expect(readCompactNotebookScores(book,text)).toBeNull();
});

it.each(["J'ai 0,5 point.", 'J’ai 0,5', "j'ai zéro virgule cinq point", "J'ai deux points"])
  ('flags a bare possible G homophone as uncertain: %s', text => {
    expect(couldBeBareGDictation(book, text)).toBe(true);
    expect(couldBeBareGDictation(createNotebook('short', questions.slice(0,6)), text)).toBe(false);
  });

it.each(['G 0,5 point.', 'gé zéro virgule cinq', 'ligne G 0,5 point', "J’ai 0,5 point pour la question 1.2", "J'ai mis deux points à la ligne A"])
  ('does not flag an explicitly identified question: %s', text => {
    expect(couldBeBareGDictation(book, text)).toBe(false);
  });

it.each(['G 0,5 point.', 'gé zéro virgule cinq', 'ligne G 0,5 point'])('keeps the explicit G grade: %s', text => {
  expect(next(text).copies[1].points).toEqual({'rubric-6':0.5});
});
