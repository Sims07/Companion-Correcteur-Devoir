import { LOCAL_MEMORY_CORRECTION_ID_KEY } from '../../../correction/domain/localMemory.ts';

export function getLocalMemoryCorrectionId(): string | null {
  try {
    const existing = window.localStorage.getItem(LOCAL_MEMORY_CORRECTION_ID_KEY);
    if (existing) return existing;
    const id = `correction-${crypto.randomUUID()}`;
    window.localStorage.setItem(LOCAL_MEMORY_CORRECTION_ID_KEY, id);
    return id;
  } catch {
    return null;
  }
}
