import { useState } from 'react';
import type { Milestone, Plan, PlanInput, TaskInput } from '../core/models.ts';
import { taskDefinition } from '../core/models.ts';
import { MilestoneEditor } from './MilestoneEditor.tsx';

function newTask(): TaskInput {
  return { id: crypto.randomUUID(), title: '', topicId: '', kind: 'reading', minutes: 30,
    priority: 1, dependencies: [], acceptance: '', rationale: '', stage: '基础补强' };
}

function TaskFields({ task, tasks, onChange, onRemove }: { task: TaskInput; tasks: TaskInput[];
  onChange: (task: TaskInput) => void; onRemove: () => void }) {
  const field = (key: keyof TaskInput, value: string | number | string[]) => onChange({ ...task, [key]: value });
  return <section className="task-editor">
    <div className="form-row"><label>任务名称<input required value={task.title} onChange={e => field('title', e.target.value)} /></label>
      <label>能力或练习主题<input required value={task.topicId} onChange={e => field('topicId', e.target.value)} placeholder="例如：受众判断、协作沟通或检索评测" /></label></div>
    <div className="form-row"><label>任务类型<select value={task.kind} onChange={e => field('kind', e.target.value)}>
      <option value="reading">资料阅读</option><option value="practice">练习</option><option value="verification">独立验证</option>
      <option value="project">项目准备</option><option value="review">复习</option></select></label>
      <label>预计分钟<input type="number" required min="1" value={task.minutes} onChange={e => field('minutes', Number(e.target.value))} /></label>
      <label>优先级（1 最高）<input type="number" required min="1" value={task.priority} onChange={e => field('priority', Number(e.target.value))} /></label></div>
    <label>所在阶段<input required value={task.stage} onChange={e => field('stage', e.target.value)} /></label>
    <label>为什么准备<input required value={task.rationale} onChange={e => field('rationale', e.target.value)} /></label>
    <label>完成条件<input required value={task.acceptance} onChange={e => field('acceptance', e.target.value)} /></label>
    <fieldset><legend>前置任务</legend>{tasks.filter(item => item.id !== task.id).map(item => <label className="check" key={item.id}>
      <input type="checkbox" checked={task.dependencies.includes(item.id)} onChange={e => field('dependencies', e.target.checked
        ? [...task.dependencies, item.id] : task.dependencies.filter(id => id !== item.id))} />{item.title || '未命名任务'}</label>)}</fieldset>
    <button type="button" className="text-button danger" onClick={onRemove}>移除这项任务</button>
  </section>;
}

export function PlanEditor({ goalId, initial, earliestDate, lockedTaskIds, busy, onSave, onCancel }: {
  goalId: string; initial?: Plan; earliestDate: string; lockedTaskIds: string[]; busy: boolean;
  onSave: (input: PlanInput, fromDate: string) => Promise<void>; onCancel: () => void }) {
  const [title, setTitle] = useState(initial?.title ?? '面试复习计划');
  const [tasks, setTasks] = useState<TaskInput[]>(() => initial?.tasks.map(taskDefinition) ?? [newTask()]);
  const [fromDate, setFromDate] = useState(initial?.replan?.fromDate ?? earliestDate);
  const [uncovered, setUncovered] = useState(initial?.uncovered.join('\n') ?? '');
  const [milestones, setMilestones] = useState<Milestone[]>(initial?.milestones ?? []);
  const removeTask = (id: string) => {
    setTasks(tasks.filter(item => item.id !== id).map(item => ({ ...item, dependencies: item.dependencies.filter(value => value !== id) })));
    setMilestones(milestones.map(item => ({ ...item, taskIds: item.taskIds.filter(value => value !== id) })));
  };
  return <form className="card form" onSubmit={e => { e.preventDefault(); void onSave({ goalId, title, tasks, milestones,
    uncovered: uncovered.split('\n').map(line => line.trim()).filter(Boolean) }, fromDate); }}>
    <div className="section-heading"><h2>{initial?.status === 'active' ? '整体重排' : initial ? '修订计划草稿' : '制定复习计划'}</h2><button type="button" onClick={onCancel}>取消</button></div>
    <p className="muted">先拆解要做的事情，系统按可用时间和依赖排期。保存后先预览，再启用。</p>
    {initial && <p className="notice">保存后保留旧稿并生成新草稿，按当前材料和时间预算重新检查。正式计划不会立即改变。</p>}
    <label>计划名称<input required value={title} onChange={e => setTitle(e.target.value)} /></label>
    {(initial?.status === 'active' || initial?.replan) && <label>未完成任务从哪天开始重排<input type="date" required value={fromDate}
      disabled={!!initial.replan && initial.status === 'draft'} onChange={e => setFromDate(e.target.value)} /></label>}
    {!!lockedTaskIds.length && <p className="notice">已有进度或作答的任务定义已锁定，重排会保留其证据。需要新的验收条件时请新增任务。</p>}
    {tasks.map(task => <fieldset key={task.id} disabled={lockedTaskIds.includes(task.id)}><TaskFields task={task} tasks={tasks}
      onChange={updated => setTasks(tasks.map(item => item.id === updated.id ? updated : item))}
      onRemove={() => removeTask(task.id)} /></fieldset>)}
    <button type="button" onClick={() => setTasks([...tasks, newTask()])}>＋ 添加任务</button>
    <MilestoneEditor milestones={milestones} tasks={tasks} onChange={setMilestones} />
    <label>本轮暂不覆盖（每行一项）<textarea value={uncovered} onChange={e => setUncovered(e.target.value)} /></label>
    {milestones.some(item => !item.taskIds.length) && <p className="notice">每个里程碑需关联至少一项任务；移除任务后请检查关联。</p>}
    <button className="primary" disabled={busy || tasks.length === 0 || milestones.some(item => !item.taskIds.length)}>生成排期草稿</button>
  </form>;
}
