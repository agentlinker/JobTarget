export interface Calendar {
  startDate: string;
  endDate: string;
  /** Sunday through Saturday, matching UTC day-of-week. */
  weeklyMinutes: number[];
  exceptions: Record<string, number>;
}

export function parseDate(value: string): Date {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)
      || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error(`无效日期：${value}`);
  }
  return date;
}

export function addDays(value: string, days: number): string {
  const date = parseDate(value);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function datesBetween(start: string, end: string): string[] {
  const count = (parseDate(end).getTime() - parseDate(start).getTime()) / 86_400_000;
  if (count < 0 || count > 730) throw new Error('计划时间范围必须为 1 至 731 天');
  return Array.from({ length: count + 1 }, (_, index) => addDays(start, index));
}

export function validateCalendar(calendar: Calendar): void {
  datesBetween(calendar.startDate, calendar.endDate);
  if (calendar.weeklyMinutes.length !== 7) throw new Error('每周预算必须包含七天');
  const values = [...calendar.weeklyMinutes, ...Object.values(calendar.exceptions)];
  if (values.some(value => !Number.isInteger(value) || value < 0 || value > 1440)) {
    throw new Error('每日预算必须为 0 至 1440 的整数分钟');
  }
  Object.keys(calendar.exceptions).forEach(parseDate);
}

export function capacityOn(calendar: Calendar, date: string): number {
  return calendar.exceptions[date] ?? calendar.weeklyMinutes[parseDate(date).getUTCDay()]!;
}
