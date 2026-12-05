import type { Calendar } from './calendar.ts';
import type { Allocation } from './schedule.ts';
import type { TaskKind, TaskStatus } from './progress.ts';

export interface GoalInput {
  name: string;
  description: string;
  timezone: string;
  calendar: Calendar | null;
}
export interface Goal extends GoalInput { id: string; version: number }

export interface TaskInput {
  id: string;
  title: string;
  topicId: string;
  kind: TaskKind;
  minutes: number;
  priority: number;
  dependencies: string[];
  acceptance: string;
  rationale: string;
  stage: string;
}
export interface Task extends TaskInput {
  status: TaskStatus;
  actualMinutes: number;
  startDate: string;
  endDate: string;
  allocations: Allocation[];
}
export interface PlanInput {
  goalId: string;
  title: string;
  uncovered: string[];
  tasks: TaskInput[];
  milestones?: Milestone[];
}
export interface Milestone {
  id: string;
  title: string;
  dueDate: string;
  taskIds: string[];
}
export interface ReviseDraftInput {
  planId: string;
  expectedVersion: number;
  plan: PlanInput;
}
export interface ReplanInput {
  sourcePlanId: string;
  expectedVersion: number;
  fromDate: string;
  plan: PlanInput;
}
export interface ReplanSource { sourcePlanId: string; sourceVersion: number; fromDate: string }
export interface Plan {
  id: string;
  goalId: string;
  title: string;
  status: 'draft' | 'active' | 'archived' | 'completed';
  version: number;
  baseGoalVersion: number;
  uncovered: string[];
  tasks: Task[];
  milestones: Milestone[];
  replan: ReplanSource | null;
}

export function taskDefinition(task: TaskInput): TaskInput {
  return { id: task.id, title: task.title, topicId: task.topicId, kind: task.kind, minutes: task.minutes,
    priority: task.priority, dependencies: [...task.dependencies].sort(), acceptance: task.acceptance,
    rationale: task.rationale, stage: task.stage };
}

export interface AttemptInput {
  planId: string; taskId: string; guideId?: string; question: string; answer: string; hinted: boolean; variant: boolean;
}

export interface MoveTaskInput {
  planId: string; taskId: string; expectedVersion: number; startDate: string; endDate: string;
}

export type GoalAttemptInput = Omit<AttemptInput, 'planId' | 'taskId' | 'guideId'> & { goalId: string; topicId: string };
