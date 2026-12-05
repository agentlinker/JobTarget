import type { Calendar } from './calendar.ts';
import type { Plan, PlanInput, Task } from './models.ts';
import { taskDefinition } from './models.ts';
import { scheduleTasks } from './schedule.ts';
import { validateMilestones } from './milestones.ts';

export function replanTasks(source: Plan, input: PlanInput, calendar: Calendar, fromDate: string, evidenceTaskIds: string[]): Task[] {
  if (input.goalId !== source.goalId) throw new Error('重排不能更换目标');
  if (fromDate < calendar.startDate || fromDate > calendar.endDate) throw new Error('重排起始日期超出目标日期范围');
  for (const old of source.tasks) {
    const next = input.tasks.find(task => task.id === old.id);
    if (old.status !== 'pending' || evidenceTaskIds.includes(old.id)) {
      if (!next) throw new Error(`需要保留已有进度或证据的任务「${old.title}」`);
      if (JSON.stringify(taskDefinition(old)) !== JSON.stringify(taskDefinition(next))) {
        throw new Error(`任务「${old.title}」已有进度或证据，不可更改定义；请新增任务`);
      }
    }
  }
  const fixed = source.tasks.filter(task => ['done', 'skipped', 'cancelled'].includes(task.status));
  const pending = input.tasks.filter(task => !fixed.some(old => old.id === task.id));
  if (pending.some(task => task.dependencies.some(id => fixed.some(old => old.id === id && old.status !== 'done')))) {
    throw new Error('前置任务已跳过或取消，请先调整任务依赖');
  }
  const completed = fixed.filter(task => task.status === 'done');
  const schedules = new Map(scheduleTasks({ ...calendar, startDate: fromDate }, pending, completed).map(task => [task.id, task]));
  const tasks = input.tasks.map(task => {
    const old = source.tasks.find(item => item.id === task.id);
    return fixed.find(item => item.id === task.id) ?? { ...task, ...schedules.get(task.id)!,
      status: old?.status ?? 'pending', actualMinutes: old?.actualMinutes ?? 0 };
  });
  validateMilestones(input.milestones ?? [], tasks, calendar);
  return tasks;
}
