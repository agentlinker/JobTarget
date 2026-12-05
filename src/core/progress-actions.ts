import type { Plan } from './models.ts';
import { completionSchema, moveTaskSchema, idSchema } from './schemas.ts';
import { z } from 'zod';

export const progressActionSchema = z.discriminatedUnion('type', [
  completionSchema.extend({ type: z.literal('complete') }),
  moveTaskSchema.extend({ type: z.literal('move') }),
  z.object({ type: z.literal('undo'), planId: idSchema, taskId: idSchema, changeId: idSchema, expectedVersion: z.number().int().positive() }).strict(),
]);
export type ProgressAction = z.infer<typeof progressActionSchema>;
export interface ChangeReference { operationId: string; planId: string; taskId: string; version: number; undone: boolean }
export interface ProgressReceipt {
  operationId: string; planId: string; taskId: string; taskTitle: string; version: number; status: string;
  actualMinutes: number; startDate: string; endDate: string;
}

export function resolveProgressAction(text: string, plan: Plan | null, changes: ChangeReference[]): ProgressAction | null {
  const complete = /^(?:请)?(?:将|把)「([^「」\r\n]+)」标记(?:为)?(?:已)?完成[，,]\s*实际(?:用时|耗时)(\d+)分钟[。.]?$/.exec(text.trim());
  const move = /^(?:请)?(?:将|把)「([^「」\r\n]+)」改期到(\d{4}-\d{2}-\d{2})至(\d{4}-\d{2}-\d{2})[。.]?$/.exec(text.trim());
  const undo = /^(?:请)?撤销最近一次对「([^「」\r\n]+)」的进度修改[。.]?$/.exec(text.trim());
  const match = complete ?? move ?? undo;
  if (!match) return null;
  if (!plan || plan.status !== 'active') throw new Error('请先启用计划再记录进度');
  const tasks = plan.tasks.filter(task => task.title === match[1]);
  if (tasks.length !== 1) throw new Error('任务名称无法唯一匹配当前计划，请在计划页检查');
  const task = tasks[0]!;
  const base = { planId: plan.id, taskId: task.id, expectedVersion: plan.version };
  if (complete) return progressActionSchema.parse({ ...base, type: 'complete', actualMinutes: Number(complete[2]) });
  if (move) return progressActionSchema.parse({ ...base, type: 'move', startDate: move[2], endDate: move[3] });
  const change = changes.find(item => item.planId === plan.id && item.taskId === task.id && !item.undone && item.version === plan.version);
  if (!change) throw new Error('这项任务没有可直接撤销的最近修改，请在计划页检查');
  return progressActionSchema.parse({ ...base, type: 'undo', changeId: change.operationId });
}

export function progressReceipt(plan: Plan, taskId: string, operationId: string): ProgressReceipt {
  const task = plan.tasks.find(item => item.id === taskId);
  if (!task) throw new Error('操作结果缺少任务');
  return { operationId, planId: plan.id, taskId, taskTitle: task.title, version: plan.version, status: task.status,
    actualMinutes: task.actualMinutes, startDate: task.startDate, endDate: task.endDate };
}
