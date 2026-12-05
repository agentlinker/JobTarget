import type { Correction } from './corrections.ts';
export function correctionTaskId(item: Correction): string {
  return `review:${item.attemptId}:${item.assessmentRevision}:correction:${item.revision}`;
}
export function correctionTaskSource(taskId: string, corrections: Correction[]): Correction | undefined {
  return corrections.find(item => correctionTaskId(item) === taskId);
}
