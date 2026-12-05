import { projectTrainingSteps } from '../core/project-training.ts';
import type { ProjectBrief } from '../core/projects.ts';
import { useState } from 'react';
import { projectPracticeTaskId } from '../core/project-practice-source.ts';
import type { ProjectPracticeInput } from '../core/project-practice.ts';
import type { Plan } from '../core/models.ts';
export interface ProjectPracticeActions { plan?: Plan; busy: boolean; onPropose: (input: ProjectPracticeInput) => Promise<boolean> }
export function ProjectPracticeComposer({ brief, index, actions }: { brief: ProjectBrief; index?: number; actions: ProjectPracticeActions }) {
  const [topic, setTopic] = useState('项目表达'), [date, setDate] = useState(''), [minutes, setMinutes] = useState(30);
  const { plan, busy, onPropose } = actions;
  const briefId = brief.id, layered = index === undefined, steps = projectTrainingSteps(brief);
  const label = layered ? '分层训练' : '项目练习';
  if (!plan) return <p className="muted">先启用准备计划，再安排项目训练。</p>;
  const existing = plan.tasks.filter(task => layered ? steps.some(step => step.id === task.id) : task.id === projectPracticeTaskId(briefId, index));
  if (existing.length) return <section><p>已安排，可到练习记录中选择对应任务作答；完成不代表能力通过。</p>{existing.map(task => <p key={task.id}>{task.stage} · {task.status === 'done' ? '已完成' : task.status === 'skipped' ? '已跳过' : task.status === 'cancelled' ? '已取消' : task.status === 'in_progress' ? '进行中' : '待完成'}</p>)}</section>;
  return <form className="form" onSubmit={event => { event.preventDefault(); void onPropose({ planId: plan.id, expectedVersion: plan.version, briefId, ...(layered ? { training: 'layered' as const } : { followupIndex: index }),
    topicId: topic, earliestDate: date, minutes }); }}><p className="muted">生成提案后检查计划并确认；原排期保留，使用剩余时间。</p>
    {layered && <p>项目概述 → {steps[1]!.stage} → {steps.length - 2} 项连续追问，共 {steps.length} 项、预计 {steps.length * minutes} 分钟。依次完成，每项保存自己的回答，再评估和安排复测。</p>}
    <label>能力主题<input aria-label={`${label}主题`} list={`practice-topics-${briefId}-${index}`} required maxLength={200} value={topic} onChange={event => setTopic(event.target.value)} /></label>
    <datalist id={`practice-topics-${briefId}-${index}`}>{[...new Set(plan.tasks.map(task => task.topicId))].map(value => <option key={value} value={value} />)}</datalist>
    <div className="form-row"><label>最早开始<input aria-label={`${label}日期`} type="date" required value={date} onChange={event => setDate(event.target.value)} /></label>
      <label>{layered ? '每项预计分钟' : '预计分钟'}<input aria-label={`${label}分钟`} type="number" min={1} max={100000} required value={minutes} onChange={event => setMinutes(Number(event.target.value))} /></label></div>
    <button disabled={busy}>{layered ? '安排分层表达训练' : '安排这条追问'}</button>
  </form>;
}
