import { addDays } from './calendar.ts';
import type { DailyReview } from './daily-review.ts';
import { taskDefinition } from './models.ts';
import type { Goal, Plan, ReplanInput } from './models.ts';

export function dailyReplan(record: DailyReview, source: Plan, goal: Goal, today: string): ReplanInput | null {
  if (!goal.calendar) return null;
  if (record.goalId !== goal.id || source.goalId !== goal.id || source.status !== 'active') return null;
  if (!record.hasUnfinished || !source.tasks.some(task => ['pending', 'in_progress'].includes(task.status))) return null;
  const fromDate = [addDays(record.date, 1), today, goal.calendar.startDate].sort().at(-1)!;
  if (fromDate > goal.calendar.endDate) return null;
  return { sourcePlanId: source.id, expectedVersion: source.version, fromDate,
    plan: { goalId: goal.id, title: `根据 ${record.date} 记录调整排期`, uncovered: source.uncovered,
      milestones: source.milestones, tasks: source.tasks.map(taskDefinition) } };
}
