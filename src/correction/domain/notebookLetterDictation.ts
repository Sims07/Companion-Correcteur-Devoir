import { notebookVoiceReference } from './notebookVoiceReference.ts';
import { NotebookDictationError } from './voiceNotebookFeedback.ts';
import type { Notebook } from './voiceNotebook.ts';

type Command = { type: 'open'; copyId: string } |
  { type: 'score'; copyId: string; questionId: string; points: number };

const phoneticLetters: Record<string, string> = {
  'bé': 'B', 'cé': 'C', 'dé': 'D', 'effe': 'F', 'gé': 'G', 'ache': 'H',
  'ji': 'J', 'ka': 'K', 'elle': 'L', 'emme': 'M', 'enne': 'N',
  'pé': 'P', 'ku': 'Q', 'erre': 'R', 'esse': 'S', 'té': 'T',
  'vé': 'V', 'double vé': 'W', 'ixe': 'X', 'i grec': 'Y', 'zède': 'Z',
};
// Exact spellings only: do not infer a nearby letter from an unknown token.
const referencePattern = Object.keys(phoneticLetters).sort((a,b) => b.length-a.length).join('|')
  + '|[a-z]{2}|[a-z](?:[ -][a-z])?';
const simpleNumbers = ['zéro','un','deux','trois','quatre','cinq','six','sept','huit','neuf','dix',
  'onze','douze','treize','quatorze','quinze','seize','dix sept','dix huit','dix neuf'];
const tens = ['','','vingt','trente','quarante','cinquante','soixante'];
function under100(n: number): string {
  if (n < 20) return simpleNumbers[n];
  if (n < 70) return tens[Math.floor(n/10)] + (n%10 === 0 ? '' : n%10 === 1 ? ' et un' : ' ' + simpleNumbers[n%10]);
  if (n < 80) return 'soixante' + (n === 71 ? ' et onze' : ' ' + simpleNumbers[n-60]);
  return 'quatre vingt' + (n === 80 ? '' : ' ' + simpleNumbers[n-80]);
}
function frenchInteger(n: number) {
  if (n < 100) return under100(n);
  return (n < 200 ? 'cent' : simpleNumbers[Math.floor(n/100)] + ' cent') + (n%100 ? ' ' + under100(n%100) : '');
}
const writtenNumbers = new Map(Array.from({ length: 1000 }, (_, n) => [frenchInteger(n), String(n)]));
const cleanNumbers = (text: string) => text.toLocaleLowerCase('fr').replace(/[-‑–]/g, ' ')
  .replace(/\bune\b/g, 'un').replace(/\b(vingt|cent)s\b/g, '$1').replace(/\s+/g, ' ').trim();

function integerText(text: string) {
  return /^\d{1,5}$/.test(text) ? text : writtenNumbers.get(text);
}
function fractionalText(text: string): string | undefined {
  if (/^\d{1,3}$/.test(text)) return text;
  const tokens = text.split(' ');
  if (tokens.length > 8) return undefined;
  const digits = tokens.map(token => simpleNumbers.indexOf(token));
  if (digits.length <= 3 && digits.every(digit => digit >= 0 && digit <= 9)) return digits.join('');
  // A leading zero in the fractional part is meaningful.
  if (tokens[0] === 'zéro' && tokens.length > 1) {
    const rest = fractionalText(tokens.slice(1).join(' '));
    return rest === undefined ? undefined : '0' + rest;
  }
  return integerText(text);
}

function pointsFromText(text: string): number | undefined {
  if (/^\s*[-−+]/u.test(text)) return undefined;
  const clean = cleanNumbers(text
    .replace(/\s*[,;:]\s*(?=\b(?:virgule|points?)\b)/giu, ' ')
    .replace(/\b(virgule|point)\b\s*[,;:]\s*/giu, '$1 ')
    .replace(/(?<=\d)\s*([.,])\s*(?=\d)/gu, '$1')
    .replace(/\s+points?\s*$/iu, ''));
  if (/^\d{1,5}(?:[.,]\d{1,3})?$/.test(clean)) return Number(clean.replace(',', '.'));
  const half = /^(.+) et demi[e]?$/.exec(clean);
  if (half) {
    const whole = integerText(half[1]);
    return whole === undefined ? undefined : Number(whole) + .5;
  }
  const decimal = /^(.+) (?:virgule|point) (.+)$/.exec(clean);
  if (decimal) {
    const whole = integerText(decimal[1]), fraction = fractionalText(decimal[2]);
    return whole !== undefined && fraction !== undefined && /^\d{1,3}$/.test(fraction)
      ? Number(whole + '.' + fraction) : undefined;
  }
  const whole = integerText(clean);
  return whole === undefined ? undefined : Number(whole);
}

/** "J'ai" and the letter G are homophones in French. Only flag the bare,
 * score-only form when G exists; a sentence with an explicit reference
 * remains available to the model. Never choose G on that basis alone. */
export function couldBeBareGDictation(notebook: Notebook, text: string): boolean {
  if (notebook.questions.length < 7) return false;
  const match = /^j['’]ai\s+(.+?)\s*[.!?]?$/iu.exec(text.trim());
  return match !== null && pointsFromText(match[1]) !== undefined;
}

const nameKey = (text: string) => text.trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr');
const trimFinalSeparator = (text: string) => text.trim().replace(/\s+et$/iu, '').trim().replace(/[.;,]+$/, '').trim();
const trimLeadingSeparator = (text: string) => text.trim().replace(/^[.;,]+\s*/u, '').replace(/^et\s+/iu, '').trim();

export class UnknownNotebookLineError extends NotebookDictationError {}
export class InvalidCompactNotebookDictationError extends NotebookDictationError {}

function fail(hint: string): never {
  throw new NotebookDictationError('Aucun point modifié. ' + hint + ' Dites par exemple « A 0, B 2, C 1,165 ».');
}


// Bare references must be independent words. Common lowercase French words are
// not aliases (e.g. "un" in a decimal, "et" between scores, "ou" in a choice).
const frenchShortWords = new Set("un et ou la le de du en au je tu il on ne ni si ce me te se sa ma ta va vu ai as es eu or".split(' '));
const bareReferencePattern = Object.keys(phoneticLetters).sort((a,b)=>b.length-a.length).join('|') + '|[a-z]{1,2}';
const compactReference = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:(ligne)\s+(\d{1,3}(?![\d.,]\d)|${referencePattern})|(${bareReferencePattern}))(?=$|[\s:,. ;])`, 'giu');

function compactFail(hint: string): never {
  throw new InvalidCompactNotebookDictationError('Aucun point modifié. '+hint+' Exemple : « A 0, B 2, C 1,165 ».');
}

/** A complete short sequence is checkable independently of the LLM.
 * Bare letters, optional units, or "ligne 2" (ordinal, not official Q2).
 * No partial interpretation, no fuzzy letter correction and no inferred scores.
 */
export function readCompactNotebookScores(notebook: Notebook, text: string): Command[] | null {
  let input=text.trim(), copyId=notebook.activeCopyId;
  const named = /^pour (?:la copie de )?([^,;]{1,120}),\s*/iu.exec(input);
  if (named) input=input.slice(named[0].length);
  input=input.replace(/^finalement,?\s+/iu,'').replace(/^je (?:vais mettre|mets)\s+/iu,'');
  const matches=[...input.matchAll(compactReference)].filter(match=>match[1] ||
    !frenchShortWords.has(match[3].toLocaleLowerCase('fr')) || match[3]===match[3].toUpperCase());
  if (!matches.length || matches[0].index!==0) return null;
  const segments=matches.map((match,i)=> {
    const raw=input.slice(match.index+match[0].length,matches[i+1]?.index);
    const value=trimFinalSeparator(raw.replace(/^(?:\s*[,;:.]\s*|\s*virgule\b\s*)+/iu,''));
    return {match,value,points:pointsFromText(value)};
  });
  // Long forms with explicitly spoken units remain under the previous checker.
  if (segments.every(({match,value})=>match[1] && !/^\d+$/.test(match[2]) && /\bpoints?$/iu.test(value))) return null;
  // Reject invalid precision or explicit conflicting alternatives, but leave
  // general French sentences, ranges and grouped instructions to the LLM.
  if (segments.some(({points})=>points===undefined)) {
    if (segments.some(({value})=>/^[-−+]?\s*\d+[.,]\s*\d{4,}(?:\s+points?)?$/iu.test(value)))
      compactFail('La note doit avoir trois décimales au plus.');
    if (segments.every(({value,points})=>points!==undefined || !value || /^[+-−]?\s*\d+(?:[.,]\d+)?\s*(?:ou\s+\d+(?:[.,]\d+)?)?(?:\s+points?)?$/iu.test(value)))
      compactFail('Une note est absente, négative ou ambiguë.');
    return null;
  }
  if (named) {
    const copies=notebook.copies.filter(copy=>nameKey(copy.label)===nameKey(named[1]));
    if (copies.length!==1) compactFail('La copie citée est inconnue ou ambiguë.');
    copyId=copies[0].id;
  }
  if (!copyId || !notebook.copies.some(copy=>copy.id===copyId)) compactFail('Sélectionnez une copie.');
  if (segments.length>(copyId===notebook.activeCopyId?60:59)) compactFail('La dictée est trop longue.');
  const byAlias=new Map(notebook.questions.map((q,i)=>[notebookVoiceReference(i),q]));
  const commands: Command[]=copyId===notebook.activeCopyId?[]:[{type:'open',copyId}];
  const used=new Set<string>();
  for (const {match,points} of segments) {
    const spelling=(match[2]??match[3]).toLocaleLowerCase('fr');
    const question=/^\d+$/.test(spelling) && match[1] ? notebook.questions[Number(spelling)-1] :
      byAlias.get(phoneticLetters[spelling]??spelling.replace(/[ -]/g,'').toUpperCase());
    if (!question) throw new UnknownNotebookLineError('Aucun point modifié. La ligne citée ne figure pas dans le barème.');
    if (used.has(question.id)) compactFail('Une ligne a été citée plusieurs fois.');
    used.add(question.id);
    commands.push({type:'score',copyId,questionId:question.id,points:points!});
  }
  return commands;
}

/**
 * An independent check of a fully explicit list against the displayed leaf order.
 * Free formulations are interpreted by the local LLM; this parser never writes
 * a score. A directly recognized unknown line is a separate error.
 */
export function readNotebookLetterScores(notebook: Notebook, text: string): Command[] | null {
  const compact = readCompactNotebookScores(notebook, text);
  if (compact) return compact;
  if (!/\blignes?\b/iu.test(text)) return null;
  let input = text.trim();
  let copyId = notebook.activeCopyId;
  const named = /^pour (?:la copie de )?([^,;]{1,120}),\s*/iu.exec(input);
  if (named) {
    const matches = notebook.copies.filter(copy => nameKey(copy.label) === nameKey(named[1]));
    if (matches.length !== 1) fail('La copie citée est inconnue ou ambiguë.');
    copyId = matches[0].id;
    input = input.slice(named[0].length);
  }
  if (!copyId || !notebook.copies.some(copy => copy.id === copyId)) fail('Sélectionnez une copie.');
  input = input.replace(/^finalement,?\s+/iu, '').replace(/^je (?:vais mettre|mets)\s+/iu, '');
  const reference = new RegExp(String.raw`\bligne\s+(${referencePattern})(?=$|[\s:,. ;])`, 'giu');
  const matches = [...input.matchAll(reference)];
  if (!matches.length || matches.length > (copyId === notebook.activeCopyId ? 60 : 59)) fail('Une lettre de ligne manque ou la dictée est trop longue.');
  const prefix = input.slice(0, matches[0].index).trim();
  const lineFirst = !prefix;
  const commands: Command[] = copyId === notebook.activeCopyId ? [] : [{ type: 'open', copyId }];
  const used = new Set<string>();
  const byAlias = new Map(notebook.questions.map((question,index) => [notebookVoiceReference(index),question]));
  for (const [i, match] of matches.entries()) {
    const spelling = match[1].toLocaleLowerCase('fr');
    const alias = phoneticLetters[spelling] ?? spelling.replace(/[ -]/g,'').toUpperCase();
    const question = byAlias.get(alias);
    if (!question) throw new UnknownNotebookLineError('Aucun point modifié. La ligne citée ne figure pas dans le barème.');
    if (used.has(question.id)) fail('Une ligne a été citée plusieurs fois.');
    used.add(question.id);
    let value: string;
    if (lineFirst) {
      const after = input.slice(match.index+match[0].length, matches[i+1]?.index);
      // Punctuation next to a letter is a separator, even without whitespace.
      // Punctuation between two digits remains part of the numeric value.
      value = trimFinalSeparator(after.replace(/^(?:\s*[,;:.]\s*|\s*virgule\b\s*)+/iu, ''));
    } else {
      const previous = i ? matches[i-1].index + matches[i-1][0].length : 0;
      const before = trimLeadingSeparator(input.slice(previous, match.index));
      const ending = /^(.*?)\s+(?:pour|à)\s+la\s*$/iu.exec(before);
      if (!ending) fail('La formulation de la note est ambiguë.');
      value = ending[1];
    }
    const points = pointsFromText(value);
    if (points === undefined || !Number.isFinite(points)) fail('La note dictée n’est pas lisible avec trois décimales au plus.');
    commands.push({ type: 'score', copyId, questionId: question.id, points });
  }
  if (!lineFirst && !/^\s*[.]?\s*$/u.test(input.slice(matches.at(-1)!.index + matches.at(-1)![0].length))) fail('La fin de la dictée est ambiguë.');
  return commands;
}
