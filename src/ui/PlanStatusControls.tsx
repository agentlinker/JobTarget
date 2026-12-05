import type { Plan } from '../core/models.ts';
import { tasksSettled } from '../core/plan-status.ts';
export function PlanStatusControls({ plan, hasActive, busy, onChange }: {
  plan: Plan; hasActive: boolean; busy: boolean; onChange: (status: 'active' | 'completed') => void;
}) {
  if (plan.status === 'completed') return <section className="card"><h2>本轮已结束</h2>
    <p>任务与原答保留。继续本轮后可查看练习、记录反馈并安排复测或面试补强。</p>
    {hasActive && <p className="notice">已有其他启用计划，不能直接恢复这轮计划。</p>}
    <button disabled={busy || hasActive} onClick={() => onChange('active')}>继续本轮准备</button></section>;
  if (plan.status !== 'active' || !tasksSettled(plan)) return null;
  return <section className="card"><h2>本轮任务已处理</h2>
    <p>完成 {plan.tasks.filter(task => task.status === 'done').length} 项，跳过 {plan.tasks.filter(task => task.status === 'skipped').length} 项，取消 {plan.tasks.filter(task => task.status === 'cancelled').length} 项。</p>
    <p>结束本轮会停止这份计划的日常执行，不代表面试能力已通过。历史保留，之后可以继续本轮。</p>
    <button disabled={busy} onClick={() => onChange('completed')}>确认结束本轮</button></section>;
}
