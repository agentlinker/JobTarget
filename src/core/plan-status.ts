import { z } from 'zod';
import { idSchema } from './schemas.ts';
import type { Plan } from './models.ts';
export const planStatusSchema = z.object({
  planId: idSchema, expectedVersion: z.number().int().positive(), status: z.enum(['active', 'completed']),
}).strict();
export type PlanStatusInput = z.infer<typeof planStatusSchema>;
export function tasksSettled(plan: Plan): boolean {
  return plan.tasks.length > 0 && plan.tasks.every(task => ['done', 'skipped', 'cancelled'].includes(task.status));
}
