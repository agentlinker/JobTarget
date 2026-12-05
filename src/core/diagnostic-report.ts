import type { Diagnostic } from './diagnostics.ts';
import type { SavedAttempt } from './progress.ts';
import { assessCapability } from './progress.ts';
export function diagnosticReport(diagnostic: Diagnostic, attempts: SavedAttempt[]) {
  const relevant = attempts.filter(item => item.goalId === diagnostic.goalId);
  return { ...diagnostic, items: diagnostic.items.map(item => ({ ...item, verified: assessCapability(item.topicId, relevant),
    attemptIds: relevant.filter(attempt => attempt.topicId === item.topicId).map(attempt => attempt.id) })) };
}
