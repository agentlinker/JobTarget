import { z } from 'zod';
import { idSchema, dateSchema } from './schemas.ts';
import type { Task } from './models.ts';
import type { Calendar } from './calendar.ts';
import { moveScheduledTask } from './reschedule.ts';

export const taskStatusSchema = z.object({
  planId: idSchema, taskId: idSchema, expectedVersion: z.number().int().positive(),
  status: z.enum(['pending', 'in_progress', 'skipped', 'cancelled']),
  startDate: dateSchema.optional(), endDate: dateSchema.optional(),
}).strict().refine(input => Boolean(input.startDate) === Boolean(input.endDate), '恢复日期需同时填写开始与结束');
export type TaskStatusInput = z.infer<typeof taskStatusSchema>;
export type TaskStatusChange = Pick<TaskStatusInput, 'status' | 'startDate' | 'endDate'>;
const inactive = (task: Task) => task.status === 'skipped' || task.status === 'cancelled';

export function transitionTask(calendar: Calendar, tasks: Task[], input: TaskStatusInput): Task {
  const task = tasks.find(item => item.id === input.taskId);
  if (!task) throw new Error('任务不存在');
  if (task.status === 'done') throw new Error('已完成任务请使用撤销，不可直接重置状态');
  if (task.status === input.status) throw new Error('任务已经处于该状态');
  const restoring = inactive(task) && input.status === 'pending';
  if (input.startDate && !restoring) throw new Error('只有恢复任务可以指定排期');
  if (inactive(task) && input.status === 'in_progress') throw new Error('请先恢复待办，再开始任务');
  if (input.status === 'in_progress' && task.dependencies.some(id => tasks.find(item => item.id === id)?.status !== 'done')) {
    throw new Error('请先完成前置任务');
  }
  if (['skipped', 'cancelled'].includes(input.status) && tasks.some(item => item.dependencies.includes(task.id) && !inactive(item))) {
    throw new Error('仍有后续任务依赖本任务，请先调整依赖或跳过、取消后续任务');
  }
  const updated: Task = { ...task, status: input.status };
  if (!restoring) return updated;
  if (task.dependencies.some(id => tasks.some(item => item.id === id && inactive(item)))) throw new Error('请先恢复前置任务');
  return moveScheduledTask(calendar, tasks.map(item => item.id === task.id ? updated : item), {
    taskId: task.id, startDate: input.startDate ?? task.startDate, endDate: input.endDate ?? task.endDate,
  });
}
