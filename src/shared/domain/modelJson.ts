export type ModelJsonRepair = 'markdown-suffix' | 'missing-root-brace' | 'missing-root-brace-and-markdown-suffix';

/** Closing the root object is opt-in. Only use it for completed generations with a strict downstream schema. */
export function parseModelJson(raw: string, onRepair?: (repair: ModelJsonRepair) => void): unknown {
  const source = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<\/?think>/gi, '').trim()
    .replace(/^\x60{3}(?:json)?\s*/i, '').replace(/\s*\x60{3}$/, '');
  const start = source.search(/[{\[]/);
  if (start < 0) throw new Error('La réponse du modèle ne respecte pas le format attendu : aucun objet JSON n’a été trouvé.');
  const first = source[start];
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  for (let index = start; index < source.length; index += 1) {
    const character = source[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') inString = true;
    else if (character === '{') stack.push('}');
    else if (character === '[') stack.push(']');
    else if (character === '}' || character === ']') {
      if (stack.pop() !== character) throw new Error('La réponse du modèle contient un JSON invalide.');
      if (stack.length === 0) {
        try {
          const parsed: unknown = JSON.parse(source.slice(start, index + 1));
          if (/^\s*\*\*\s*$/.test(source.slice(index + 1))) onRepair?.('markdown-suffix');
          return parsed;
        }
        catch { throw new Error('La réponse du modèle contient un JSON invalide.'); }
      }
    }
  }
  const body = source.slice(start).trimEnd();
  const withoutMarkdown = body.replace(/\s*\*\*$/, '');
  if (onRepair && first === '{' && !inString && stack.length === 1 && withoutMarkdown.endsWith('}')) {
    try {
      const parsed: unknown = JSON.parse(withoutMarkdown + '}');
      onRepair(body === withoutMarkdown ? 'missing-root-brace' : 'missing-root-brace-and-markdown-suffix');
      return parsed;
    } catch { /* The missing brace was not the only syntax error. */ }
  }
  if (first === '{' || first === '[') throw new Error('Réponse tronquée : le JSON du modèle est incomplet.');
  throw new Error('La réponse du modèle ne contient aucun objet JSON complet.');
}
