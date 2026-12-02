/** Exact legacy imports observed on main 6ed00a6 (2026-12-02).
 * This is a debt inventory, not an exemption for files or directories.
 * Never add an entry to make a new dependency pass. Remove each resolved edge
 * in the same PR that repairs it. See docs/architecture.md.
 */
export const knownArchitectureDebt: readonly string[] = [
  "correction/application/rubricAuditTask.ts -> ../adapters/ai/rubricAuditOllama.ts",
  "shared/ui/useScientificDiagramDraft.ts -> ../adapters/storage/scientificDiagramDraft.ts",
];
