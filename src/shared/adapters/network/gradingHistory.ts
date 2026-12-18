import type { GradingCallDiagnostic, GradingTargetDiagnostic } from '../../ports/gradingDiagnostics.ts';

const STORAGE_KEY = 'companion-correcteur:grading-diagnostics:v1';
const MAX_TARGETS = 250;
let targets: Map<string, GradingTargetDiagnostic> | undefined;
let scheduled = false;

function history() {
  if (!targets) {
    targets = new Map();
    try {
      const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]') as GradingTargetDiagnostic[];
      for (const item of saved) {
        targets.set(item.target.targetId, item.result === 'pending' ? { ...item, result: 'cancelled' } : item);
      }
    } catch { /* The live inspector also works without storage. */ }
  }
  return targets;
}

function persistSoon() {
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => {
    scheduled = false;
    if (!targets) return;
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(loadGradingHistory())); }
    catch { /* Keep the live history when local storage is unavailable. */ }
  });
}

export function loadGradingHistory(): GradingTargetDiagnostic[] {
  return [...history().values()];
}

export function findGradingTarget(targetId: string) {
  return history().get(targetId);
}

export function releaseGradingHistory(): void { targets = undefined; }

export function clearGradingHistory() {
  history().clear();
  try { window.localStorage.removeItem(STORAGE_KEY); } catch { /* Local storage may be unavailable. */ }
}

export function recordGradingCall(call: GradingCallDiagnostic) {
  const previous = findGradingTarget(call.target.targetId);
  const calls = [...(previous?.calls ?? [])];
  const index = calls.findIndex(item => item.id === call.id);
  if (index >= 0) calls[index] = call;
  else calls.push(call);
  recordGradingTarget({
    target: call.target, result: previous?.result ?? 'pending',
    attempts: Math.max(previous?.attempts ?? 0, call.attempt), calls,
  });
}

export function recordGradingTarget(item: GradingTargetDiagnostic) {
  const records = history();
  records.delete(item.target.targetId);
  records.set(item.target.targetId, item);
  if (records.size > MAX_TARGETS) records.delete(records.keys().next().value!);
  persistSoon();
}
