import { ExceptionDates } from './ExceptionDates.tsx';
import type { ReactNode } from 'react';
import { useState } from 'react';
import type { GoalInput } from '../core/models.ts';
import { addDays } from '../core/calendar.ts';

function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function GoalForm({ onSave, busy, initial, children }: { onSave: (goal: GoalInput) => Promise<void>; busy: boolean; initial?: GoalInput; children?: ReactNode }) {
  const [name, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [hasBudget, setHasBudget] = useState(initial ? !!initial.calendar : true);
  const [startDate, setStartDate] = useState(initial?.calendar?.startDate ?? today());
  const [endDate, setEndDate] = useState(initial?.calendar?.endDate ?? addDays(today(), 28));
  const [weekly, setWeekly] = useState(initial?.calendar?.weeklyMinutes ?? [0, 60, 60, 60, 60, 60, 0]);
  const [timezone, setTimezone] = useState(initial?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [exceptions, setExceptions] = useState(Object.entries(initial?.calendar?.exceptions ?? {}).sort().map(([date, minutes]) => ({ date, minutes })));
  const [error, setError] = useState('');
  return <form className="card form" onSubmit={event => {
    event.preventDefault();
    if (new Set(exceptions.map(row => row.date)).size !== exceptions.length) { setError('例外日期不能重复'); return; }
    setError(''); void onSave({ name, description, timezone,
      calendar: hasBudget ? { startDate, endDate, weeklyMinutes: weekly, exceptions: Object.fromEntries(exceptions.map(row => [row.date, row.minutes])) } : null });
  }}>
    <section className="stack" aria-label="目标"><h2>目标</h2>
    <label>目标名称<input aria-label="目标名称" required value={name} onChange={event => setName(event.target.value)} placeholder="例如：运营校招 · 两周准备，或后端开发 · 一面" /></label>
    <label>目标描述<textarea aria-label="目标描述" value={description} onChange={event => setDescription(event.target.value)} placeholder="例如：准备 AI Agent 岗位面试，重点补齐工程实践与方案表达；可包含多个公司的岗位。" /></label></section>
    <section className="stack" aria-label="时间预算"><h2>时间预算 <span className="budget-help" tabIndex={0} aria-label="时间预算说明" aria-describedby="budget-help-text">ⓘ<span id="budget-help-text" role="tooltip">修改可用时间会重新安排未完成任务；先检查差异再确认。容量不足时不会保存任何修改。更换岗位方向后，也请重新检查原计划内容是否适合。</span></span></h2>
    <label><input type="checkbox" aria-label="设置时间预算" checked={hasBudget} onChange={event => setHasBudget(event.target.checked)} />设置时间预算（也可以稍后补充）</label>
    <fieldset disabled={!hasBudget}><div className="form-row"><label>开始日期<input aria-label="目标开始日期" required type="date" value={startDate} onChange={event => setStartDate(event.target.value)} /></label>
      <label>目标日期<input aria-label="目标结束日期" required type="date" min={startDate} value={endDate} onChange={event => setEndDate(event.target.value)} /></label></div>
    <fieldset><legend>每周可用时间 / 分钟</legend><div className="week-budget">{['日', '一', '二', '三', '四', '五', '六'].map((day, index) =>
      <label key={day}>周{day}<input aria-label={`周${day}分钟`} type="number" min="0" max="1440" required value={weekly[index]}
        onChange={event => setWeekly(weekly.map((value, i) => i === index ? Number(event.target.value) : value))} /></label>)}</div></fieldset>
    <label>时区<input aria-label="目标时区" required value={timezone} onChange={event => setTimezone(event.target.value)} placeholder="Asia/Shanghai" /></label>
    <ExceptionDates rows={exceptions} start={startDate} end={endDate} onChange={setExceptions} />
    {children}</fieldset></section>{error && <p role="alert" className="error">{error}</p>}
    <button className="primary" disabled={busy}>{initial ? '预览修改' : '创建目标'}</button>
  </form>;
}
