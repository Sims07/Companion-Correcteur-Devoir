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

const nameKey = (text: string) => text.trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr');
const trimFinalSeparator = (text: string) => text.trim().replace(/\s+et$/iu, '').trim().replace(/[.;,]+$/, '').trim();
const trimLeadingSeparator = (text: string) => text.trim().replace(/^[.;,]+\s*/u, '').replace(/^et\s+/iu, '').trim();

export class UnknownNotebookLineError extends NotebookDictationError {}

function fail(hint: string): never {
  throw new NotebookDictationError('Aucun point modifié. ' + hint + ' Dites par exemple « ligne A, 1,125 point ».');
}

/**
 * An independent check of a fully explicit list against the displayed leaf order.
 * Free formulations are interpreted by the local LLM; this parser never writes
 * a score. A directly recognized unknown line is a separate error.
 */
export function readNotebookLetterScores(notebook: Notebook, text: string): Command[] | null {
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
