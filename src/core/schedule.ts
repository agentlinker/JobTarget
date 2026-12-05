import { capacityOn, datesBetween, validateCalendar } from './calendar.ts';
import type { Calendar } from './calendar.ts';

export interface SchedulingTask {
  id: string;
  minutes: number;
  dependencies: string[];
  priority: number;
}

export interface Allocation { date: string; minutes: number }
export interface ScheduledTask {
  id: string;
  startDate: string;
  endDate: string;
  allocations: Allocation[];
}

function validateTasks(tasks: SchedulingTask[]): void {
  const ids = new Set<string>();
  for (const task of tasks) {
    if (!task.id.trim() || ids.has(task.id)) throw new Error('任务标识为空或重复');
    if (!Number.isInteger(task.minutes) || task.minutes <= 0) {
      throw new Error('预计投入必须为正整数分钟');
    }
    if (!Number.isInteger(task.priority) || task.priority < 1) throw new Error('优先级必须为正整数');
    ids.add(task.id);
  }
}

function orderedTasks(tasks: SchedulingTask[], fixed: ScheduledTask[]): SchedulingTask[] {
  const pending = [...tasks].sort((a, b) => a.priority - b.priority);
  const result: SchedulingTask[] = [];
  const done = new Set(fixed.map(task => task.id));
  while (pending.length) {
    const index = pending.findIndex(task => task.dependencies.every(id => done.has(id)));
    if (index === -1) throw new Error('任务依赖存在循环或缺少前置任务');
    const [task] = pending.splice(index, 1);
    result.push(task!);
    done.add(task!.id);
  }
  return result;
}

function allocate(task: SchedulingTask, earliest: string, remaining: Map<string, number>): Allocation[] {
  let needed = task.minutes;
  const allocations: Allocation[] = [];
  for (const [date, capacity] of remaining) {
    if (date < earliest || capacity === 0) continue;
    const minutes = Math.min(needed, capacity);
    allocations.push({ date, minutes });
    remaining.set(date, capacity - minutes);
    needed -= minutes;
    if (needed === 0) return allocations;
  }
  throw new Error(`时间预算不足：任务 ${task.id} 尚缺 ${needed} 分钟，请缩减范围或延后目标日期`);
}

export function scheduleTasks(calendar: Calendar, tasks: SchedulingTask[], fixed: ScheduledTask[] = []): ScheduledTask[] {
  validateCalendar(calendar);
  validateTasks(tasks);
  if (new Set([...tasks, ...fixed].map(task => task.id)).size !== tasks.length + fixed.length) throw new Error('任务标识重复');
  const remaining = new Map(datesBetween(calendar.startDate, calendar.endDate)
    .map(date => [date, capacityOn(calendar, date)]));
  for (const task of fixed) for (const allocation of task.allocations) {
    if (remaining.has(allocation.date)) remaining.set(allocation.date, Math.max(0, remaining.get(allocation.date)! - allocation.minutes));
  }
  const result = new Map<string, ScheduledTask>(fixed.map(task => [task.id, task]));
  for (const task of orderedTasks(tasks, fixed)) {
    const earliest = task.dependencies.reduce((date, id) => {
      const end = result.get(id)!.endDate;
      return end > date ? end : date;
    }, calendar.startDate);
    const allocations = allocate(task, earliest, remaining);
    result.set(task.id, { id: task.id, startDate: allocations[0]!.date,
      endDate: allocations.at(-1)!.date, allocations });
  }
  return [...result.values()];
}
