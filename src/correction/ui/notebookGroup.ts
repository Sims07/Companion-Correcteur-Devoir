/** Keep full class names as entered and give short identifiers a visible label. */
export function notebookGroupLabel(group: string) {
  if (!group.trim()) return 'Sans groupe';
  return /^[\p{L}\d]$/u.test(group.trim()) ? 'Classe ' + group.trim() : group;
}
