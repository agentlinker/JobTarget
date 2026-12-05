import { z } from 'zod';
import { dateSchema, idSchema } from './schemas.ts';
import type { Calendar } from './calendar.ts';
import type { Task } from './models.ts';
import { scheduleTasks } from './schedule.ts';

export const taskMoveProposalSchema = z.object({
  sourcePlanId: idSchema, expectedVersion: z.number().int().positive(),
  title: z.string().trim().min(1).max(200),
  moves: z.array(z.object({ taskId: idSchema, startDate: dateSchema, endDate: dateSchema }).strict()).min(1).max(500),
}).strict().refine(input => new Set(input.moves.map(move => move.taskId)).size === input.moves.length, '改期任务重复');
export type TaskMoveProposalInput = z.infer<typeof taskMoveProposalSchema>;

export function moveTaskBatch(calendar: Calendar, tasks: Task[], moves: TaskMoveProposalInput['moves']): Task[] {
  const selected = new Set(moves.map(move => move.taskId));
  for (const move of moves) {
    const task = tasks.find(item => item.id === move.taskId);
    if (!task || !['pending', 'in_progress'].includes(task.status)) throw new Error('只有未完成任务可以改期');
    if (move.startDate < calendar.startDate || move.endDate > calendar.endDate) throw new Error('改期超出目标日期范围');
  }
  const scheduled = new Map(tasks.filter(task => !selected.has(task.id)).map(task => [task.id, task]));
  const pending = tasks.filter(task => selected.has(task.id)).sort((a, b) => a.priority - b.priority);
  while (pending.length) {
    const index = pending.findIndex(task => task.dependencies.every(id => scheduled.has(id)));
    if (index < 0) throw new Error('任务依赖存在循环或缺少前置任务');
    const task = pending.splice(index, 1)[0]!;
    const move = moves.find(item => item.taskId === task.id)!;
    const fixed = [...scheduled.values()].filter(item => !['skipped', 'cancelled'].includes(item.status));
    const result = scheduleTasks({ ...calendar, startDate: move.startDate, endDate: move.endDate }, [task], fixed);
    const dates = result.find(item => item.id === task.id)!;
    scheduled.set(task.id, { ...task, ...dates });
  }
  const result = tasks.map(task => scheduled.get(task.id)!);
  for (const task of result) {
    if (['skipped', 'cancelled'].includes(task.status)) continue;
    if (task.dependencies.some(id => scheduled.get(id)!.endDate > task.startDate)) throw new Error('改期违反任务依赖，请同时调整相关任务');
  }
  return result;
}
