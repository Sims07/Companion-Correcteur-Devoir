import type { Rubric } from '../../correction/api/index.ts';

/** Decode only the structured, redacted client preview. No model text, image,
 * request ID, endpoint, raw arguments or unrecognised label is copied. */
export function exportedZoomDiagnostics(payload: string | undefined, rubric?: Rubric) {
  if (!payload) return undefined;
  let parsed: unknown;
  try { parsed = JSON.parse(payload); } catch { return undefined; }
  const object = (value: unknown): Record<string, unknown> | undefined =>
    value !== null && typeof value === 'object' && !Array.isArray(value)
      ? value as Record<string, unknown> : undefined;
  const attempts = object(parsed)?.attempts;
  if (!Array.isArray(attempts)) return undefined;
  const measured = (value: unknown, maximum: number): number | null =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= maximum
      ? Math.round(value) : null;
  const number = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
  const criterionId = (label: unknown) => rubric?.criteria.find((item, index) =>
    label === (index + 1) + '/' + rubric.criteria.length + ' · ' + item.title)?.id ?? null;
  const events = attempts.flatMap((attempt: unknown) => {
    const zoom = object(object(attempt)?.smartZoom);
    if (!zoom || (zoom.status !== 'inspected' && zoom.status !== 'rejected')) return [];
    const region = object(zoom.region);
    const page = region?.page, x = region?.x, y = region?.y, width = region?.width, height = region?.height;
    const validRegion = number(page) && Number.isSafeInteger(page) && page >= 1 && page <= 1000
      && number(x) && number(y) && number(width) && number(height)
      && x >= 0 && y >= 0 && width >= 0.04 && width <= 0.8 && height >= 0.04 && height <= 0.8
      && x + width <= 1.000001 && y + height <= 1.000001;
    return [{
      status: zoom.status,
      criterionId: criterionId(zoom.criterion),
      ...(typeof zoom.subcriterionId === 'string' && rubric?.criteria.some(c => c.id === zoom.subcriterionId || c.subcriteria?.some(s => s.id === zoom.subcriterionId)) ? { subcriterionId: zoom.subcriterionId } : {}),
      ...(typeof zoom.rejectionReason === 'string' && ['Arguments JSON invalides.', 'Budget atteint ou outil indisponible.', 'Zone déjà inspectée : ajuste ou élargis le cadre', 'Zone déjà inspectée ou très similaire.', 'La vue globale contient déjà tous les pixels disponibles.', 'Région de zoom invalide.', 'Page de zoom inconnue.', 'Coordonnées de zoom invalides.', 'Zone de zoom hors limites (minimum 4 %, maximum 80 % par axe).'].includes(zoom.rejectionReason) ? { rejectionReason: zoom.rejectionReason } : {}),
      ...(zoom.globalUsed !== undefined ? { globalUsed: measured(zoom.globalUsed, 100), used: measured(zoom.used, 10) } : {}),
      region: validRegion ? { page, x, y, width, height } : null,
      ...(zoom.sourceWidth !== undefined ? {
        sourceWidth: measured(zoom.sourceWidth, 100000), sourceHeight: measured(zoom.sourceHeight, 100000),
        viewWidth: measured(zoom.viewWidth, 100000), viewHeight: measured(zoom.viewHeight, 100000),
      } : {}),
      cropWidth: measured(zoom.cropWidth, 1600),
      cropHeight: measured(zoom.cropHeight, 1600),
      cropMs: measured(zoom.cropMs, 24 * 3600 * 1000),
    }];
  });
  const rounds = attempts.flatMap((attempt: unknown) => {
    const round = object(object(attempt)?.smartZoomRound);
    if (!round) return [];
    const turn = measured(round.turn, 100), cropCount = measured(round.cropCount, 100);
    const responseMs = measured(round.responseMs, 24 * 3600 * 1000);
    if (turn === null || turn < 1 || cropCount === null || responseMs === null) return [];
    return [{ criterionId: criterionId(round.criterion), turn, cropCount, responseMs,
      ...(round.cachedTokens !== undefined ? { cachedTokens: measured(round.cachedTokens, 1000000) } : {}),
      ...(round.attachedImages !== undefined ? { attachedImages: measured(round.attachedImages, 100),
        previousResponseReferenced: round.previousResponseReferenced === true,
        toolSchemaCharacters: measured(round.toolSchemaCharacters, 1000000) } : {}),
      inputTokens: measured(round.inputTokens, 1000000), outputTokens: measured(round.outputTokens, 1000000) }];
  });
  // Older traces without the tool offered are unmeasured, not zero zooms.
  const offered = attempts.some((attempt: unknown) => {
    const value = object(attempt);
    return value?.input === '[TEXT / IMAGE REDACTED]' &&
      Array.isArray(value.tools) && value.tools.includes('inspect_region');
  });
  const waits = attempts.flatMap((attempt: unknown) => {
    const ms = measured(object(attempt)?.inspectionWaitMs, 24 * 3600 * 1000);
    return ms === null ? [] : [ms];
  });
  if (!offered && events.length === 0 && rounds.length === 0 && !waits.length) return undefined;
  const comparisons = attempts.flatMap((attempt: unknown) => {
    const item = object(object(attempt)?.inspectionComparison);
    if (item?.reason !== 'visual') return [];
    const verdict = (value: unknown) => {
      const v = object(value);
      if (!v || !number(v.points)) return undefined;
      return { points: v.points, confidence: ['low', 'medium', 'high'].includes(String(v.confidence)) ? String(v.confidence) : null };
    };
    const before = verdict(item.before), after = verdict(item.after);
    if (!before || !after) return [];
    return [{ reason: 'visual', subcriterionId: rubric?.criteria.flatMap(c => [c.id, ...(c.subcriteria ?? []).map(s => s.id)]).find(id => id === item.subcriterionId) ?? null,
      before, after, pointsChanged: before.points !== after.points, confidenceChanged: before.confidence !== after.confidence,
      evidenceChanged: item.evidenceChanged === true }];
  });
  return {
    ...(comparisons.length ? { comparisons } : {}),
    ...(rounds.some(round => round.attachedImages !== undefined) ? { requestsSent: attempts.filter((attempt: unknown) => object(attempt)?.input === '[TEXT / IMAGE REDACTED]').length } : {}),
    offered,
    ...(waits.length ? { inspectionWaitMs: waits.reduce((total, ms) => total + ms, 0) } : {}),
    observedRequests: events.length,
    cropsPrepared: events.filter(event => event.status === 'inspected').length,
    rejected: events.filter(event => event.status === 'rejected').length,
    events,
    // Legacy previews did not measure the provider responses per round.
    ...(rounds.length ? { rounds, cropsInReadableResponses: rounds.reduce((sum, round) => sum + round.cropCount, 0) } : {}),
  };
}
