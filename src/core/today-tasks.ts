import type { Task } from './models.ts';

export function todayTasks(tasks: Task[], today: string) {
  const done = new Set(tasks.filter(task => task.status === 'done').map(task => task.id));
  const due = tasks.filter(task => ['pending', 'in_progress'].includes(task.status) && task.startDate <= today);
  const ready = due.filter(task => task.dependencies.every(id => done.has(id))).sort((a, b) =>
    Number(b.status === 'in_progress') - Number(a.status === 'in_progress') || a.priority - b.priority || a.startDate.localeCompare(b.startDate));
  const blocked = due.filter(task => !task.dependencies.every(id => done.has(id)));
  return { focus: ready.slice(0, 3), remaining: ready.slice(3), blocked, readyCount: ready.length };
}
