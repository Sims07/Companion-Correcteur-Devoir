export type ModelJsonRepair = 'markdown-suffix' | 'missing-root-brace' | 'missing-root-brace-and-markdown-suffix'
  | 'structural-syntax';

const invalidJson = () => new Error('La réponse du modèle contient un JSON invalide.');
const truncatedJson = () => new Error('Réponse tronquée : le JSON du modèle est incomplet.');

/** Use structural repair only for completed generations with downstream schema validation. */
function readModelJson(raw: string, onRepair?: (repair: ModelJsonRepair) => void): { text: string; value: unknown } {
  let source = raw.trim();
  if (/^[{[]/.test(source)) {
    try { return { text: source, value: JSON.parse(source) }; }
    catch { /* Look for a JSON envelope or a recoverable syntax error. */ }
  }
  while (/^<think>/i.test(source)) {
    const closingTag = /<\/think>/i.exec(source);
    if (!closingTag) throw truncatedJson();
    source = source.slice(closingTag.index + closingTag[0].length).trimStart();
  }
  const start = source.search(/[{[]/);
  if (start < 0) throw new Error('La réponse du modèle ne respecte pas le format attendu : aucun objet JSON n’a été trouvé.');

  const stack: string[] = [];
  const trailingCommas: number[] = [];
  let inString = false;
  let escaped = false;
  let lastToken = '';
  let lastTokenIndex = start;
  let end = source.length;
  for (let index = start; index < source.length; index += 1) {
    const character = source[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') {
        inString = false;
        lastToken = character;
        lastTokenIndex = index;
      }
      continue;
    }
    if (character === '"') inString = true;
    else if (character === '{') stack.push('}');
    else if (character === '[') stack.push(']');
    else if (character === '}' || character === ']') {
      if (stack.pop() !== character) throw invalidJson();
      if (lastToken === ',' && onRepair) trailingCommas.push(lastTokenIndex);
      if (!stack.length) {
        end = index + 1;
        break;
      }
    }
    if (!/\s/.test(character)) {
      lastToken = character;
      lastTokenIndex = index;
    }
  }

  if (inString || (stack.length && !onRepair)) throw truncatedJson();
  const suffix = source.slice(end).trim();
  const body = source.slice(start, end).trimEnd();
  // A dangling comma can also introduce a missing member. Only remove commas
  // immediately before a closing delimiter actually supplied by the model.
  const withoutEnvelope = stack.length ? body.replace(/\s*(?:\*\*)?\s*(?:\x60{3})?\s*$/, '') : body;
  if (stack.length && /[{[]$/.test(withoutEnvelope)) throw truncatedJson();
  let clean = '';
  let cursor = start;
  for (const comma of trailingCommas) {
    // Keep the malformed empty container invalid (e.g. {,} or [,]).
    if (/[{[]\s*$/.test(source.slice(cursor, comma))) throw invalidJson();
    clean += source.slice(cursor, comma);
    cursor = comma + 1;
  }
  clean += source.slice(cursor, start + withoutEnvelope.length);
  const normalized = clean + stack.slice().reverse().join('');
  let value: unknown;
  try { value = JSON.parse(normalized); }
  catch { throw stack.length ? truncatedJson() : invalidJson(); }

  if (trailingCommas.length || stack.length > 1 || stack[0] === ']') onRepair?.('structural-syntax');
  else if (stack.length === 1) onRepair?.(/\*\*/.test(body.slice(withoutEnvelope.length)) ? 'missing-root-brace-and-markdown-suffix' : 'missing-root-brace');
  else if (/^\*\*(?:\s*\x60{3})?$/.test(suffix)) onRepair?.('markdown-suffix');
  return { text: normalized, value };
}

export function normalizeModelJson(raw: string, onRepair?: (repair: ModelJsonRepair) => void): string {
  return readModelJson(raw, onRepair).text;
}

export function parseModelJson(raw: string, onRepair?: (repair: ModelJsonRepair) => void): unknown {
  return readModelJson(raw, onRepair).value;
}

export type ModelJsonSyntax = 'valid' | 'repairable' | 'invalid';
export type ModelJsonDiagnosticRepair = ModelJsonRepair | 'envelope';

/** Inspect the original syntax and use exactly the normalization used by correction. */
export function diagnoseModelJson(raw: string, completed: boolean): {
  syntax: ModelJsonSyntax; normalized?: string; repair?: ModelJsonDiagnosticRepair; position?: number;
} {
  let position: number | undefined;
  try {
    const value: unknown = JSON.parse(raw);
    if (value !== null && typeof value === 'object') return { syntax: 'valid', normalized: raw };
  } catch (error) {
    const offset = error instanceof SyntaxError ? /\bposition (\d+)\b/.exec(error.message) : null;
    if (offset) position = Number(offset[1]);
  }
  try {
    const diagnostic: { repair: ModelJsonDiagnosticRepair } = { repair: 'envelope' };
    const normalized = normalizeModelJson(raw, completed ? type => { diagnostic.repair = type; } : undefined);
    const { repair } = diagnostic;
    if (position === undefined && repair === 'missing-root-brace') position = raw.trimEnd().length;
    return { syntax: 'repairable', normalized, repair, ...(position !== undefined ? { position } : {}) };
  } catch {
    return { syntax: 'invalid', ...(position !== undefined ? { position } : {}) };
  }
}
