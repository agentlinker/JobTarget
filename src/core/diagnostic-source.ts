import type { Diagnostic } from './diagnostics.ts';
export function diagnosticTaskId(diagnostic: Diagnostic, itemId: string): string { return `diagnostic:${diagnostic.goalId}:${diagnostic.version}:${itemId}`; }
export function diagnosticTaskSource(taskId: string, diagnostics: Diagnostic[]) {
  for (const diagnostic of diagnostics) {
    const item = diagnostic.items.find(item => diagnosticTaskId(diagnostic, item.id) === taskId);
    if (item) return { diagnostic, item };
  }
  return null;
}
