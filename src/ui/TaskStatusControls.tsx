import { useState } from 'react';
import type { Task } from '../core/models.ts';
import type { TaskStatusChange } from '../core/task-status.ts';

export function TaskStatusControls({ task, busy, onChange }: {
  task: Task; busy: boolean; onChange: (change: TaskStatusChange) => void;
}) {
  const [startDate, setStartDate] = useState(task.startDate);
  const [endDate, setEndDate] = useState(task.endDate);
  if (task.status === 'done') return null;
  const inactive = task.status === 'skipped' || task.status === 'cancelled';
  return <details><summary>调整任务状态</summary>
    <p className="muted">跳过或取消保留原答与历史排期，不算能力通过，也不再占用新排期容量。有后续依赖时，请先处理后续任务。恢复会重新检查预算。</p>
    <div className="inline">
      {task.status === 'pending' && <button disabled={busy} onClick={() => onChange({ status: 'in_progress' })}>开始任务</button>}
      {task.status === 'in_progress' && <button disabled={busy} onClick={() => onChange({ status: 'pending' })}>暂停并回到待办</button>}
      {task.status !== 'skipped' && <button disabled={busy} onClick={() => onChange({ status: 'skipped' })}>跳过任务</button>}
      {task.status !== 'cancelled' && <button disabled={busy} onClick={() => onChange({ status: 'cancelled' })}>取消任务</button>}
    </div>
    {inactive && <div className="form-row">
      <label>恢复开始<input aria-label={`${task.title}恢复开始`} type="date" value={startDate} onChange={event => setStartDate(event.target.value)} /></label>
      <label>恢复结束<input aria-label={`${task.title}恢复结束`} type="date" value={endDate} onChange={event => setEndDate(event.target.value)} /></label>
      <button disabled={busy || !startDate || !endDate} onClick={() => onChange({ status: 'pending', startDate, endDate })}>恢复待办</button>
    </div>}
  </details>;
}
