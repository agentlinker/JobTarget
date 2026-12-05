import { z } from 'zod';
import { addDays } from './calendar.ts';
import type { Plan } from './models.ts';

export const reminderSettingsSchema = z.object({
  enabled: z.boolean(), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  timezone: z.string().max(100).refine(value => { try { new Intl.DateTimeFormat('en', { timeZone: value }); return true; } catch { return false; } }),
}).strict();
export type ReminderSettings = z.infer<typeof reminderSettingsSchema>;
export type ReminderRequest = { id: string; at: number };
export type ReminderStatus = { settings: ReminderSettings; permission: number | null; through: string | null;
  scheduled: number; skippedDates: string[]; error: string | null };
export interface ReminderBridge {
  status(): Promise<number>; authorize(): Promise<boolean>; list(): Promise<ReminderRequest[]>;
  add(request: ReminderRequest): Promise<void>; remove(id: string): Promise<void>;
}
function formatter(timezone: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}
function localStamp(format: Intl.DateTimeFormat, at: number) {
  const p = Object.fromEntries(format.formatToParts(at).map(part => [part.type, part.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
function instant(stamp: string, format: Intl.DateTimeFormat): number | null {
  const target = Date.parse(stamp + ':00Z'); let guess = target;
  for (let i = 0; i < 4; i++) guess += target - Date.parse(localStamp(format, guess) + ':00Z');
  // Both sides of a DST overlap are considered; a skipped wall-clock time is not shifted silently.
  const matches = [-120, -60, -30, 0, 30, 60, 120].map(minutes => guess + minutes * 60_000)
    .filter(at => localStamp(format, at) === stamp);
  return matches.length ? Math.min(...matches) : null;
}
export function reminderSchedule(plans: Plan[], raw: ReminderSettings, now: number) {
  const settings = reminderSettingsSchema.parse(raw), format = formatter(settings.timezone);
  const today = localStamp(format, now).slice(0, 10), through = addDays(today, 29);
  const dates = new Set(plans.filter(plan => plan.status === 'active').flatMap(plan => plan.tasks)
    .filter(task => ['pending', 'in_progress'].includes(task.status) && ['review', 'verification'].includes(task.kind)
      && task.endDate >= today && task.endDate <= through).map(task => task.endDate));
  const requests: ReminderRequest[] = [], skippedDates: string[] = [];
  if (settings.enabled) for (const date of [...dates].sort()) {
    const at = instant(`${date}T${settings.time}`, format);
    if (at === null) skippedDates.push(date);
    else if (at > now) requests.push({ id: `interview-helper.review.${date}`, at });
  }
  return { through, requests, skippedDates };
}
