import { z } from 'zod';
import { dateSchema, goalSchema, idSchema } from './schemas.ts';
import type { Goal, Plan, Task } from './models.ts';
import type { Calendar } from './calendar.ts';

export const goalUpdateSchema = z.object({
  id: idSchema, expectedVersion: z.number().int().positive(),
  expectedPlan: z.object({ id: idSchema, version: z.number().int().positive() }).strict().nullable(),
  goal: goalSchema, fromDate: dateSchema,
}).strict();
export type GoalUpdateInput = z.infer<typeof goalUpdateSchema>;
export interface GoalUpdatePreview { before: Goal; sourcePlan: Plan | null; tasks: Task[] | null; replanned: boolean }
export interface GoalUpdateResult { before: Goal; goal: Goal; plan: Plan | null }
export function sameCalendar(a: Calendar | null, b: Calendar | null): boolean {
  if (a === null || b === null) return a === b;
  return a.startDate === b.startDate && a.endDate === b.endDate && a.weeklyMinutes.every((value, i) => value === b.weeklyMinutes[i])
    && [...new Set([...Object.keys(a.exceptions), ...Object.keys(b.exceptions)])].every(date => a.exceptions[date] === b.exceptions[date]);
}
