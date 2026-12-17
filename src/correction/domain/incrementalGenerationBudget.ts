/**
 * The OpenAI Chat Completions max_tokens budget includes reasoning tokens.
 * An incremental grading answer needs room for both the reasoning and JSON.
 * Values are upper bounds, not a request to generate that many tokens.
 */
const MAX_AUTOMATIC_OUTPUT = 8192;

export function incrementalGenerationTokenLimit(
  thinking: boolean | string,
  previousError = '',
  shape: { subcriteria: number; detailedJustifications?: boolean } = { subcriteria: 0 },
): number {
  const enabled = thinking !== false && !['false', 'off', 'none'].includes(String(thinking).toLowerCase());
  const baseline = !enabled ? 1024 : thinking === 'high' ? 4096 : thinking === 'low' ? 2048 : 3072;
  // Include one evidence field, one explanation and the JSON keys per scored leaf.
  // Reserve the original thinking headroom independently of that JSON estimate.
  const json = Math.ceil((384 + shape.subcriteria * (shape.detailedJustifications ? 256 : 144)) / 512) * 512;
  const initial = Math.min(MAX_AUTOMATIC_OUTPUT, baseline + Math.max(0, json - 1024));
  return isIncrementalGenerationLimitError(previousError) ? Math.min(MAX_AUTOMATIC_OUTPUT, initial * 2) : initial;
}

export function isIncrementalGenerationLimitError(error: string): boolean {
  return /done_reason=length|limite de génération atteinte|atteint la limite de génération/i.test(error);
}
