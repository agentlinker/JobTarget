import { capacityOn } from './calendar.ts';
import type { Calendar } from './calendar.ts';
import type { Plan } from './models.ts';

function plannedMinutes(plan: Plan): Map<string, number> {
  const days = new Map<string, number>();
  for (const task of plan.tasks) {
    if (['skipped', 'cancelled'].includes(task.status)) continue;
    for (const item of task.allocations) days.set(item.date, (days.get(item.date) ?? 0) + item.minutes);
  }
  return days;
}

export function planImpact(source: Plan, proposal: Plan, calendar: Calendar) {
  const before = plannedMinutes(source), after = plannedMinutes(proposal);
  const days = [...new Set([...before.keys(), ...after.keys()])].sort().map(date => ({
    date, capacity: capacityOn(calendar, date), before: before.get(date) ?? 0, after: after.get(date) ?? 0,
  })).filter(day => day.before !== day.after);
  return { beforeMinutes: [...before.values()].reduce((sum, value) => sum + value, 0),
    afterMinutes: [...after.values()].reduce((sum, value) => sum + value, 0), days };
}
