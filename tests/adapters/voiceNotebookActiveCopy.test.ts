import { describe, expect, it, vi } from 'vitest';
import { addNotebookCopy, applyNotebookCommands, createNotebook } from '../../src/correction/domain/voiceNotebook.ts';
import { createVoiceNotebookTransport } from '../../src/correction/adapters/ai/voiceNotebook.ts';

const notebook = addNotebookCopy(addNotebookCopy(createNotebook('synthetic', [
  { id: 'rubric-a', label: 'Partie A', maxPoints: 4 },
  { id: 'rubric-b', label: 'Partie B', maxPoints: 4 },
  { id: 'rubric-c', label: 'Partie C', maxPoints: 4 },
  { id: 'rubric-d', label: 'Partie D', maxPoints: 4 },
]), 'id-a', 'Copie A'), 'id-b', 'Copie B');
const connection = { endpoint: 'https://test.example.invalid', model: 'test', token: '' };
const signal = new AbortController().signal;
const modelReply = (commands: object[]) => Response.json({
  choices: [{ finish_reason:'stop', message:{ content:JSON.stringify({needsClarification:false,clarificationReason:null,commands}) } }],
});
const award = (copyId:string, questionId:string, points:number) => ({type:'score',copyId,questionId,points});

describe('dictation on the selected copy', () => {
  it('gets four explicit scores from the model without changing another copy or saving the notes', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => modelReply([award('id-b','rubric-a',2),award('id-b','rubric-b',1.5),award('id-b','rubric-c',0),award('id-b','rubric-d',3)]));
    const result = await createVoiceNotebookTransport(fetcher).interpret(notebook,
      '2 points pour la question 1, 1,5 point pour la question 2, 0 point pour la question 3 et 3 points pour la question 4.',
      connection, signal);
    const proposal = applyNotebookCommands(notebook, result);
    expect(proposal.copies[1].points).toEqual({ 'rubric-a': 2, 'rubric-b': 1.5, 'rubric-c': 0, 'rubric-d': 3 });
    expect(proposal.copies[0].points).toEqual({});
    expect(notebook.copies[1].points).toEqual({});
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it.each(['Mila', 'Milah'])('replaces the requested score on %s and preserves both copies before confirmation', async name => {
    const start = { ...notebook, copies: [
      { id: 'mila', label: 'Mila', points: { 'rubric-a': 3, 'rubric-b': 1 } },
      notebook.copies[1],
    ] };
    const fetcher = vi.fn<typeof fetch>(async () => modelReply([{type:'open',copyId:'mila'},award('mila','rubric-a',2)]));
    const result = await createVoiceNotebookTransport(fetcher).interpret(start,
      `Pour la copie de ${name}, finalement je vais mettre deux points pour la question 1.`, connection, signal);
    const proposal = applyNotebookCommands(start, result);
    expect(proposal.activeCopyId).toBe('mila');
    expect(proposal.copies[0].points).toEqual({ 'rubric-a': 2, 'rubric-b': 1 });
    expect(proposal.copies[1].points).toEqual({});
    expect(start.copies[0].points['rubric-a']).toBe(3);
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('asks the teacher to choose instead of guessing between matching spoken names', async () => {
    const start = addNotebookCopy(addNotebookCopy(notebook, 'mila', 'Mila'), 'milah', 'Milah');
    const fetcher = vi.fn<typeof fetch>();
    await expect(createVoiceNotebookTransport(fetcher).interpret(start,
      'Pour la copie de Milah, finalement je vais mettre deux points pour la question 1.',
      connection, signal)).rejects.toThrow(/Plusieurs noms de copies se ressemblent/);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('reports an explicit spoken overflow even when Whisper omits the unit', async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(createVoiceNotebookTransport(fetcher).interpret(notebook,
      'Six pour la question 1', connection, signal)).rejects.toThrow('« Partie A » : 6 points hors barème (maximum : 4 points).');
    expect(fetcher).not.toHaveBeenCalled();
    expect(notebook.copies.every(copy => Object.keys(copy.points).length === 0)).toBe(true);
  });

  it('keeps rubric validation for local proposals', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => modelReply([award('id-b','rubric-a',6)]));
    const result = await createVoiceNotebookTransport(fetcher).interpret(notebook,
      '6 points pour la question 1', connection, signal);
    expect(() => applyNotebookCommands(notebook, result)).toThrow(/6 points hors barème \(maximum : 4 points\)/);
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it.each([
    '2 points pour la question 1 et je passe à la copie A',
    '2 points pour la question 1, 3 points pour la question 1',
    '2 points pour la question 1 ?',
    '2 points pour la question 9',
    'Copie A, 2 points pour la question 1',
  ])('does not silently consume an unmatched or ambiguous turn: %s', async text => {
    const reply = { needsClarification: true, commands: [] };
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({
      choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(reply) } }],
    }));
    const result = await createVoiceNotebookTransport(fetcher).interpret(notebook, text, connection, signal);
    expect(result).toEqual(reply);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const request = JSON.parse(String(fetcher.mock.calls[0][1]?.body));
    expect(JSON.parse(request.messages[1].content)).toMatchObject({ copieActive: 'id-b', dictee: text });
  });
});

it('uses the LLM for letters and checks the explicit answer before saving', async () => {
  const fetcher = vi.fn<typeof fetch>(async () => modelReply([award('id-b','rubric-a',1.125),award('id-b','rubric-c',.25)]));
  const port = createVoiceNotebookTransport(fetcher);
  const result = await port.interpret(notebook,'Ligne A,1,125 point, ligne C, zéro virgule vingt-cinq point.',connection,signal);
  expect(applyNotebookCommands(notebook,result).copies[1].points).toEqual({'rubric-a':1.125,'rubric-c':0.25});
  const payload = JSON.parse(String(fetcher.mock.calls[0][1]?.body));
  expect(JSON.parse(payload.messages[1].content).questions.map((q:{ligneVocale:string})=>q.ligneVocale)).toEqual(['A','B','C','D']);
  fetcher.mockResolvedValueOnce(modelReply([award('id-b','rubric-a',1),award('id-b','rubric-d',2)]));
  await expect(port.interpret(notebook,'Ligne A, 1 point, ligne Z, 2 points',connection,signal)).rejects.toThrow(/Aucun point modifié/);
  fetcher.mockResolvedValueOnce(modelReply([award('id-b','rubric-b',1.125)]));
  await expect(port.interpret(notebook,'Ligne A,1,125 point',connection,signal)).rejects.toThrow(/ne correspondent pas/);
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(notebook.copies[1].points).toEqual({});
});

it('lets the model interpret groups and a mixture of natural phrases and letters', async () => {
  const fetcher = vi.fn<typeof fetch>(async () => modelReply([award('id-b','rubric-a',0),award('id-b','rubric-b',0),award('id-b','rubric-c',0),award('id-b','rubric-d',1.125)]));
  const result = await createVoiceNotebookTransport(fetcher).interpret(notebook,
    'Zéro pour les trois premières questions, 1,125 pour la ligne D.',connection,signal);
  expect(applyNotebookCommands(notebook,result).copies[1].points).toEqual({'rubric-a':0,'rubric-b':0,'rubric-c':0,'rubric-d':1.125});
  const payload = JSON.parse(String(fetcher.mock.calls[0][1]?.body));
  expect(payload.messages[0].content).toContain('trois premières questions');
  expect(fetcher).toHaveBeenCalledOnce();
});

it.each(['A 0, B 2, C 1,165','A zéro B deux C un virgule cent soixante-cinq'])('accepts short teacher dictation even if Qwen asks for units: %s', async text=>{
  const fetcher=vi.fn<typeof fetch>(async()=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({needsClarification:true,clarificationReason:'points_missing',commands:[]})}}]}));
  const result=await createVoiceNotebookTransport(fetcher).interpret(notebook,text,connection,signal);
  expect(applyNotebookCommands(notebook,result).copies[1].points).toEqual({'rubric-a':0,'rubric-b':2,'rubric-c':1.165});
  expect(fetcher).toHaveBeenCalledOnce();
  const payload=JSON.parse(String(fetcher.mock.calls[0][1]?.body));
  expect(payload.messages[0].content).toContain('Aucun mot obligatoire');
  const input=JSON.parse(payload.messages[1].content);
  expect(input).toMatchObject({dictee:text,copieActive:'id-b'});
  expect(input).not.toHaveProperty('commandesExplicitesVerifiees');
});

it('preserves the literal short sequence even if the LLM misassigns a line or drops zero', async()=>{
  const fetcher=vi.fn<typeof fetch>(async()=>modelReply([award('id-b','rubric-c',3)]));
  const result=await createVoiceNotebookTransport(fetcher).interpret(notebook,'ligne A 0, ligne 2 3',connection,signal);
  expect(applyNotebookCommands(notebook,result).copies[1].points).toEqual({'rubric-a':0,'rubric-b':3});
  expect(fetcher).toHaveBeenCalledOnce();
  expect(notebook.copies[1].points).toEqual({});
});

it.each(['Z 2','A 1,1655','A 0 A 2','A 2 ou 3','ligne 99 2','A 2 B'])('blocks ambiguity and invalid short references despite a misleading successful model reply: %s', async text=>{
  const fetcher=vi.fn<typeof fetch>(async()=>modelReply([award('id-b','rubric-a',2)]));
  await expect(createVoiceNotebookTransport(fetcher).interpret(notebook,text,connection,signal)).rejects.toThrow(/Aucun point modifié/);
  expect(notebook.copies[1].points).toEqual({});
});

it('does not silently use the compact result on a connection failure',async()=>{
  const fetcher=vi.fn<typeof fetch>(async()=>{throw new TypeError('offline');});
  await expect(createVoiceNotebookTransport(fetcher).interpret(notebook,'A 0 B 2',connection,signal)).rejects.toThrow(/inaccessible/);
});

it('does not silently assign a score to G from the homophone, even if the model guesses it', async () => {
  const book = addNotebookCopy(createNotebook('homophone', Array.from({length:7}, (_, index) => ({
    id: 'item-'+index, label:'Question '+(index+1), maxPoints:4,
  }))), 'copy','Copie fictive');
  const fetcher = vi.fn<typeof fetch>(async () => modelReply([award('copy','item-6',0.5)]));
  const port = createVoiceNotebookTransport(fetcher);
  await expect(port.interpret(book, "J'ai 0,5 point.", connection, signal)).rejects.toThrow(/Aucun point modifié.*ligne G/);
  expect(JSON.parse(JSON.parse(String(fetcher.mock.calls[0][1]?.body)).messages[1].content).dictee).toBe("J'ai 0,5 point.");
  expect(book.copies[0].points).toEqual({});
  const result = await port.interpret(book, 'G 0,5 point.', connection, signal);
  expect(applyNotebookCommands(book,result).copies[0].points).toEqual({'item-6':0.5});
  expect(fetcher).toHaveBeenCalledTimes(2);
  fetcher.mockResolvedValueOnce(modelReply([award('copy','item-0',0.5)]));
  const explicit = await port.interpret(book, 'J’ai 0,5 point pour la question 1.', connection, signal);
  expect(applyNotebookCommands(book,explicit).copies[0].points).toEqual({'item-0':0.5});
});
