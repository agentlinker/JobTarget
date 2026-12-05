import type { Calendar } from './calendar.ts';
import { parseDate } from './calendar.ts';
import type { Milestone, Task } from './models.ts';

export function validateMilestones(milestones: Milestone[], tasks: Task[], calendar: Calendar): void {
  const ids = new Set<string>();
  const byId = new Map(tasks.map(task => [task.id, task]));
  for (const milestone of milestones) {
    parseDate(milestone.dueDate);
    if (ids.has(milestone.id)) throw new Error('里程碑标识不能重复');
    ids.add(milestone.id);
    if (milestone.dueDate < calendar.startDate || milestone.dueDate > calendar.endDate) {
      throw new Error(`里程碑「${milestone.title}」超出目标日期范围`);
    }
    if (!milestone.taskIds.length || new Set(milestone.taskIds).size !== milestone.taskIds.length) {
      throw new Error('里程碑需要关联不重复的任务');
    }
    for (const id of milestone.taskIds) {
      const task = byId.get(id);
      if (!task) throw new Error(`里程碑「${milestone.title}」关联的任务不存在`);
      if (task.endDate > milestone.dueDate) throw new Error(`任务「${task.title}」晚于里程碑「${milestone.title}」截止日期 ${milestone.dueDate}，请调整任务优先级、范围或截止日期`);
    }
  }
}

export function milestoneProgress(milestone: Milestone, tasks: Task[], today: string) {
  const completed = milestone.taskIds.filter(id => tasks.find(task => task.id === id)?.status === 'done').length;
  const total = milestone.taskIds.length;
  const status = total > 0 && completed === total ? 'done' : milestone.dueDate < today ? 'overdue' : 'pending';
  return { completed, total, status };
}
