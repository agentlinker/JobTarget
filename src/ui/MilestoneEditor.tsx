import type { Milestone, TaskInput } from '../core/models.ts';

export function MilestoneEditor({ milestones, tasks, onChange }: { milestones: Milestone[]; tasks: TaskInput[];
  onChange: (milestones: Milestone[]) => void }) {
  const update = (value: Milestone) => onChange(milestones.map(item => item.id === value.id ? value : item));
  return <section className="stack"><h3>里程碑</h3><p className="muted">明确阶段截止日期及必须完成的任务。排期和甘特图改期都会检查这些约束。</p>
    {milestones.map((item, index) => <fieldset key={item.id}><legend>里程碑 {index + 1}</legend>
      <div className="form-row"><label>里程碑名称<input required value={item.title}
        onChange={e => update({ ...item, title: e.target.value })} /></label>
        <label>截止日期<input required type="date" value={item.dueDate}
          onChange={e => update({ ...item, dueDate: e.target.value })} /></label></div>
      <p>关联任务（至少一项）</p>{tasks.map(task => <label className="check" key={task.id}>
        <input type="checkbox" checked={item.taskIds.includes(task.id)} onChange={e => update({ ...item,
          taskIds: e.target.checked ? [...item.taskIds, task.id] : item.taskIds.filter(id => id !== task.id) })} />{task.title || '未命名任务'}</label>)}
      <button type="button" className="text-button danger" onClick={() => onChange(milestones.filter(value => value.id !== item.id))}>移除里程碑</button>
    </fieldset>)}
    <button type="button" onClick={() => onChange([...milestones, { id: crypto.randomUUID(), title: '', dueDate: '', taskIds: [] }])}>＋ 添加里程碑</button>
  </section>;
}
