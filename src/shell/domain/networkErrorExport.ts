import { gradingFailureLabels, gradingStopLabels } from '../../shared/domain/gradingDiagnostics.ts';
import type { GradingCallDiagnostic, GradingTargetDiagnostic } from '../../shared/domain/gradingDiagnostics.ts';
import { isTokenCount, type ResponsesDiagnostics } from '../../shared/domain/responsesOutput.ts';

export interface ErrorExportRequest {
  method: string;
  url: string;
  intent: string;
  startedAt: string;
  durationMs: number | null;
  state: string;
  sessionOnly?: true;
  status: number | null;
  requestBody: string;
  responseBody: string;
  error: string | null;
  responsesDiagnostics?: ResponsesDiagnostics;
  generationBudget?: number;
  tokenUsage?: { promptTokens?: number; completionTokens?: number; reasoningTokens?: number };
  messageCharacters?: number;
  messageBody?: string;
  finishReason?: string;
  grading?: { target: GradingTargetDiagnostic; call?: GradingCallDiagnostic };
}

const failureOutcomes = ['json-invalid', 'no-verdict', 'length', 'interrupted', 'failed', 'incomplete', 'inconsistent'];
const endpoints = ['/v1/responses', '/v1/chat/completions', '/api/v1/chat', '/api/chat', '/api/generate', '/v1/models', '/api/v1/models', '/api/tags'];
const safeMessages = [
  'Model does not exist.',
  'Model not found',
  'Internal Server Error',
  'Failed to fetch',
  'Load failed',
  'NetworkError when attempting to fetch resource.',
  'Interrompue : la page a été rechargée',
  'Le modèle n’a pas envoyé de première réponse après 20 minutes.',
];
const safeErrorTypes = ['internal_error', 'invalid_request_error', 'server_error', 'model_not_found', 'rate_limit_error', 'authentication_error'];
const safeErrorCodes = ['unknown', 'model_not_found', 'invalid_request', 'rate_limit_exceeded', 'context_length_exceeded', 'server_error'];
const allowed = (value: unknown, list: string[]) => typeof value === 'string' && list.includes(value) ? value : null;
const count = (value: unknown) => isTokenCount(value) ? value : null;
function jsonObject(body: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(body);
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch { return null; }
}
const unresolved = (record: ErrorExportRequest) => record.state === 'error'
  || failureOutcomes.includes(record.responsesDiagnostics?.outcome ?? '')
  || Boolean(record.grading?.call?.failure) || record.grading?.call?.syntax === 'invalid' || record.grading?.call?.validation === 'invalid';

export function isRecoveredNetworkAnomaly(record: ErrorExportRequest): boolean {
  const grading = record.grading;
  return grading?.target.result === 'validated' &&
    Boolean(unresolved(record) || grading.call?.repair || (grading.call && grading.call.purpose !== 'grading'));
}

export function isExportableNetworkError(record: ErrorExportRequest): boolean {
  if (record.state === 'pending') return false;
  const grading = record.grading;
  if (!grading) return unresolved(record);
  return grading.target.result === 'failed' && Boolean(unresolved(record)
    || (grading.call && grading.target.calls.at(-1)?.id === grading.call.id));
}

const anonymousId = (value: unknown) => typeof value === 'string'
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) ? value : null;
const elapsed = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
const repairTypes = ['envelope', 'markdown-suffix', 'missing-root-brace', 'missing-root-brace-and-markdown-suffix', 'structural-syntax'];
const targetStates = ['pending', 'validated', 'review', 'failed', 'cancelled'];

function exportCall(call: GradingCallDiagnostic) {
  return {
    attempt: count(call.attempt),
    purpose: allowed(call.purpose, ['grading', 'repair', 'retry']),
    originalSyntax: allowed(call.syntax, ['valid', 'repairable', 'invalid']),
    syntaxAnomaly: allowed(call.repair, repairTypes) ?? (call.syntax === 'invalid' ? 'unrecognized-json' : null),
    errorPosition: count(call.position),
    localRepair: allowed(call.repair, repairTypes),
    localRepairSucceeded: call.syntax === 'repairable' ? Boolean(allowed(call.repair, repairTypes)) : call.syntax === 'invalid' ? false : null,
    failureStage: allowed(call.failure, Object.keys(gradingFailureLabels)),
    rejectedZooms: count(call.rejectedZooms),
    businessValidation: allowed(call.validation, ['pending', 'valid', 'invalid', 'not-run']),
    providerStatus: allowed(call.providerStatus, ['completed', 'failed', 'cancelled', 'incomplete', 'in_progress']),
    finishReason: allowed(call.finishReason, ['stop', 'length', 'tool_calls', 'content_filter', 'error', 'no_verdict']),
    normalizationMs: elapsed(call.normalizationMs),
    durationMs: elapsed(call.durationMs),
    promptTokens: count(call.promptTokens),
    generatedTokens: count(call.generatedTokens),
  };
}

function exportTarget(item: GradingTargetDiagnostic) {
  return {
    correctionId: anonymousId(item.target.correctionId), targetId: anonymousId(item.target.targetId),
    kind: allowed(item.target.kind, ['copy', 'criterion', 'subcriterion']),
    index: count(item.target.index), total: count(item.target.total),
    failureStage: allowed(item.failure, Object.keys(gradingFailureLabels)),
    retryStopped: allowed(item.retryStopped, Object.keys(gradingStopLabels)),
    attempts: count(item.attempts), finalStatus: allowed(item.result, targetStates),
  };
}

/** Metadata only by default. Explicit opt-in adds retained final answer previews of unresolved errors only, never raw HTTP payloads. */
export function buildNetworkErrorExport(records: readonly ErrorExportRequest[], generatedAt: string, storageWarning: boolean, includeDetailedMessages = false, gradingHistory: readonly GradingTargetDiagnostic[] = [], includeModelAnswers = false) {
  const durable = records.filter(record => !record.sessionOnly);
  const modelAliases = new Map<string, number>();
  const exportRequest = (record: ErrorExportRequest) => {
    const request = jsonObject(record.requestBody);
    const response = jsonObject(record.responseBody);
    const rawError = response?.error;
    const error = rawError && typeof rawError === 'object' ? rawError as Record<string, unknown> : null;
    const rawMessage = typeof error?.message === 'string' ? error.message : typeof rawError === 'string' ? rawError : record.error;
    const endpoint = (() => {
      try { return allowed(new URL(record.url).pathname, endpoints); } catch { return null; }
    })();
    // Only a known, fixed prefix and numerical group position; no assignment or student names.
    const group = /^Évaluer les attendus du schéma · (\d{1,2})\/(\d{1,2})(?: · |$)/.exec(record.intent);
    const model = typeof request?.model === 'string' ? request.model : null;
    if (model && !modelAliases.has(model)) modelAliases.set(model, modelAliases.size + 1);
    return {
      startedAt: Number.isFinite(Date.parse(record.startedAt)) ? new Date(record.startedAt).toISOString() : null,
      method: allowed(record.method, ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']),
      endpoint,
      model: model ? 'modèle-' + modelAliases.get(model) : null,
      criterionGroup: group ? { index: Number(group[1]), total: Number(group[2]) } : null,
      state: record.state === 'error' ? 'error' : 'success',
      grading: record.grading ? { ...exportTarget(record.grading.target),
        call: record.grading.call ? exportCall(record.grading.call) : null } : null,
      httpStatus: Number.isInteger(record.status) && record.status! >= 100 && record.status! <= 599 ? record.status : null,
      durationMs: typeof record.durationMs === 'number' && Number.isFinite(record.durationMs) && record.durationMs >= 0 ? record.durationMs : null,
      errorMessage: allowed(rawMessage, safeMessages) ?? (rawMessage && includeDetailedMessages ? rawMessage.slice(0, 2000) : null),
      errorMessageMasked: Boolean(rawMessage && !allowed(rawMessage, safeMessages) && !includeDetailedMessages),
      errorType: allowed(error?.type, safeErrorTypes),
      errorCode: allowed(error?.code, safeErrorCodes),
      outcome: allowed(record.responsesDiagnostics?.outcome, [...failureOutcomes, 'json-valid', 'json-repairable']),
      providerStatus: allowed(record.responsesDiagnostics?.providerStatus, ['completed', 'failed', 'cancelled', 'incomplete', 'in_progress']),
      incompleteReason: allowed(record.responsesDiagnostics?.incompleteReason, ['max_output_tokens', 'content_filter']),
      finishReason: allowed(record.finishReason, ['stop', 'length', 'tool_calls', 'content_filter', 'error']),
      generationBudget: count(record.generationBudget),
      promptTokens: count(record.tokenUsage?.promptTokens),
      generatedTokens: count(record.tokenUsage?.completionTokens),
      reasoningTokens: count(record.tokenUsage?.reasoningTokens),
      messageCharacters: count(record.messageCharacters),
    };
  };
  return {
    format: 'companion-network-errors',
    version: 2,
    generatedAt,
    historyMayBeIncomplete: storageWarning || records.length >= 100 || gradingHistory.length >= 250,
    retainedRequests: durable.length,
    detailedMessagesIncluded: includeDetailedMessages,
    modelAnswersIncluded: includeModelAnswers,
    errors: durable.filter(isExportableNetworkError).map(record => {
      const answer = typeof record.messageBody === 'string' ? record.messageBody : null;
      const preview = answer?.slice(0, 20_000) ?? null;
      return { ...exportRequest(record), ...(includeModelAnswers ? {
        modelAnswer: preview,
        modelAnswerMayBeTruncated: answer !== null && (
          answer.length > 20_000 || !isTokenCount(record.messageCharacters) || record.messageCharacters !== answer.length ||
          /… (?:contenu|message) tronqué dans l’inspecteur/.test(answer)),
      } : {}) };
    }),
    recovered: durable.filter(isRecoveredNetworkAnomaly).map(exportRequest),
    zoomWarnings: gradingHistory.flatMap(target => target.calls
      .filter(call => call.rejectedZooms && call.validation === 'valid')
      .map(call => ({ ...exportTarget(target), call: exportCall(call) }))),
    corrections: gradingHistory.filter(target => target.result === 'failed' || target.calls.some(call => call.repair
      || call.syntax === 'invalid' || call.validation === 'invalid' || call.purpose !== 'grading') || target.attempts > 1)
      .map(target => ({ ...exportTarget(target), calls: target.calls.map(exportCall) })),
  };
}
