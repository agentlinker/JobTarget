import type { AssessmentRevision } from './assessments.ts';
export type TaskKind = 'reading' | 'practice' | 'verification' | 'project' | 'review';
export type TaskStatus = 'pending' | 'in_progress' | 'done' | 'skipped' | 'cancelled';
export type Capability = 'unverified' | 'needs_prompt' | 'independent' | 'transfer';

export interface ProgressTask {
  id: string;
  kind: TaskKind;
  status: TaskStatus;
  topicId: string;
  actualMinutes: number;
}

export interface Attempt {
  id: string;
  taskId: string | null;
  topicId: string;
  question: string;
  answer: string;
  hinted: boolean;
  variant: boolean;
  createdAt: string;
  sequence?: number;
  assessment?: {
    source: 'model' | 'manual' | 'self';
    level: Exclude<Capability, 'unverified'>;
    rationale: string;
    evidence: string;
  };
}

export interface SavedAttempt extends Attempt { guideId?: string; planId: string | null; goalId: string; linkedPlanIds: string[]; assessmentHistory?: AssessmentRevision[] }

export function attemptBelongsToPlan(attempt: SavedAttempt, planId: string): attempt is SavedAttempt & { planId: string; taskId: string } {
  return attempt.planId !== null && attempt.taskId !== null && (attempt.planId === planId || attempt.linkedPlanIds.includes(planId));
}

export function completeTask<T extends ProgressTask>(task: T, input: {
  actualMinutes: number; attempts: Attempt[];
}): T {
  if (!Number.isInteger(input.actualMinutes) || input.actualMinutes < 0) {
    throw new Error('实际投入必须是非负整数分钟');
  }
  if (task.status === 'cancelled' || task.status === 'skipped') throw new Error('请先恢复该任务');
  if (task.status === 'done') throw new Error('任务已完成，不能再次覆盖实际投入');
  const answered = input.attempts.some(attempt => attempt.taskId === task.id && attempt.answer.trim());
  if (task.kind === 'verification' && !answered) throw new Error('验证任务需要先保存独立作答');
  return { ...task, status: 'done', actualMinutes: input.actualMinutes };
}

export function assessCapability(topicId: string, attempts: Attempt[]): Capability {
  const latest = attempts.filter(attempt => attempt.topicId === topicId && attempt.assessment
    && attempt.assessment.source !== 'self' && attempt.answer.trim()
    && attempt.assessment.rationale.trim() && attempt.assessment.evidence.trim()
    && attempt.answer.includes(attempt.assessment.evidence))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || (b.sequence ?? 0) - (a.sequence ?? 0))[0];
  if (!latest?.assessment) return 'unverified';
  if (latest.hinted) return 'needs_prompt';
  if (latest.assessment.level === 'transfer' && !latest.variant) return 'independent';
  return latest.assessment.level;
}
