import { useState } from 'react';
import type { Plan } from '../core/models.ts';
import { progressInstruction } from '../core/progress-instruction.ts';

export function ProgressComposer({ plan, disabled, onInsert }: { plan?: Plan; disabled: boolean; onInsert: (text: string) => void }) {
  const [type, setType] = useState<'complete' | 'move' | 'undo'>('complete');
  const [selected, setSelected] = useState('');
  const [minutes, setMinutes] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const task = plan?.tasks.find(item => item.id === selected) ?? plan?.tasks[0];
  const unique = task && plan?.tasks.filter(item => item.title === task.title).length === 1;
  const valid = type === 'complete' ? minutes !== '' && Number.isInteger(Number(minutes)) && Number(minutes) >= 0 && Number(minutes) <= 100000
    : type === 'move' ? !!startDate && !!endDate && startDate <= endDate : true;
  const insert = () => {
    if (!task || !valid || !unique) return;
    const input = type === 'complete' ? { type, taskTitle: task.title, actualMinutes: Number(minutes) }
      : type === 'move' ? { type, taskTitle: task.title, startDate, endDate } : { type, taskTitle: task.title };
    onInsert(progressInstruction(input));
  };
  return <details className="card"><summary>填写进度指令</summary>
    <p className="muted">选择一项操作后插入消息，检查内容并发送即可执行。每条指令只操作一项任务；撤销受后续修改约束。</p>
    {!plan ? <p>启用计划后可记录进度。</p> : <div className="chat-controls">
      <label>操作<select aria-label="进度操作" value={type} onChange={event => setType(event.target.value as typeof type)}>
        <option value="complete">标记完成</option><option value="move">修改日期</option><option value="undo">撤销该任务最近修改</option></select></label>
      <label>任务<select aria-label="进度任务" value={task?.id ?? ''} onChange={event => setSelected(event.target.value)}>
        {plan.tasks.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
      {type === 'complete' && <label>实际用时（分钟）<input aria-label="指令实际分钟" type="number" min={0} max={100000} step={1} value={minutes} onChange={event => setMinutes(event.target.value)} /></label>}
      {type === 'move' && <><label>开始<input aria-label="指令开始日期" type="date" value={startDate} onChange={event => setStartDate(event.target.value)} /></label>
        <label>结束<input aria-label="指令结束日期" type="date" value={endDate} onChange={event => setEndDate(event.target.value)} /></label></>}
      <button type="button" disabled={disabled || !task || !unique || !valid} onClick={insert}>插入进度指令</button>
      {!unique && task && <p className="notice">任务名称重复，请到计划页直接操作以避免歧义。</p>}
    </div>}
  </details>;
}
