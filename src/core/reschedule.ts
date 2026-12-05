import { capacityOn, datesBetween } from './calendar.ts';
import type { Calendar } from './calendar.ts';
import type { Task } from './models.ts';

export function moveScheduledTask(calendar: Calendar, tasks: Task[], change: {
  taskId: string; startDate: string; endDate: string;
}): Task {
  const task = tasks.find(item => item.id === change.taskId);
  if (!task || task.status !== 'pending' && task.status !== 'in_progress') throw new Error('只有未完成任务可以改期');
  if (change.startDate < calendar.startDate || change.endDate > calendar.endDate) throw new Error('改期超出目标日期范围');
  const allocations = [];
  let needed = task.minutes;
  for (const date of datesBetween(change.startDate, change.endDate)) {
    const reserved = tasks.filter(item => item.id !== task.id && item.status !== 'cancelled' && item.status !== 'skipped')
      .flatMap(item => item.allocations).filter(item => item.date === date)
      .reduce((sum, item) => sum + item.minutes, 0);
    const minutes = Math.min(needed, Math.max(0, capacityOn(calendar, date) - reserved));
    if (minutes > 0) allocations.push({ date, minutes });
    needed -= minutes;
    if (needed === 0) break;
  }
  if (needed) throw new Error(`改期后的时间预算不足，尚缺 ${needed} 分钟`);
  const updated = { ...task, startDate: allocations[0]!.date, endDate: allocations.at(-1)!.date, allocations };
  const all = tasks.map(item => item.id === task.id ? updated : item);
  for (const item of all) {
    if (item.status === 'skipped' || item.status === 'cancelled') continue;
    if (item.dependencies.some(id => all.find(dependency => dependency.id === id)!.endDate > item.startDate)) {
      throw new Error('改期违反任务依赖，请先调整后续任务或生成整体重排方案');
    }
  }
  return updated;
}
