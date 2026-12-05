import { planImpact } from '../core/plan-impact.ts';
import type { Calendar } from '../core/calendar.ts';
import type { Plan, Task } from '../core/models.ts';

function describe(task: Task, plan: Plan): Record<string, string> {
  return { 名称: task.title, 主题: task.topicId, 类型: task.kind, 阶段: task.stage,
    预计分钟: String(task.minutes), 优先级: String(task.priority), 前置任务: task.dependencies.map(id => plan.tasks.find(item => item.id === id)?.title ?? '任务缺失').join('、'),
    准备理由: task.rationale, 完成条件: task.acceptance, 开始日期: task.startDate, 结束日期: task.endDate,
    每日投入: task.allocations.map(item => `${item.date}: ${item.minutes} 分钟`).join('；'),
    状态: task.status, 实际分钟: String(task.actualMinutes) };
}

function TaskDiff({ source, proposal, id }: { source: Plan; proposal: Plan; id: string }) {
  const before = source.tasks.find(task => task.id === id);
  const after = proposal.tasks.find(task => task.id === id);
  const old = before ? describe(before, source) : {};
  const next = after ? describe(after, proposal) : {};
  const keys = [...new Set([...Object.keys(old), ...Object.keys(next)])].filter(key => old[key] !== next[key]);
  if (!keys.length) return null;
  return <article className="attempt"><h3>{!before ? '新增' : !after ? '移除' : '调整'} · {after?.title ?? before?.title}</h3>
    <table><thead><tr><th>项目</th><th>原计划</th><th>新提案</th></tr></thead><tbody>{keys.map(key =>
      <tr key={key}><th>{key}</th><td>{old[key] || '—'}</td><td>{next[key] || '—'}</td></tr>)}</tbody></table></article>;
}

function MilestoneList({ plan }: { plan: Plan }) {
  return <ul>{plan.milestones.map(item => <li key={item.id}>{item.title} · 截止 {item.dueDate} ·
    {item.taskIds.map(id => plan.tasks.find(task => task.id === id)?.title ?? '任务缺失').join('、')}</li>)}</ul>;
}

export function ReplanPreview({ source, proposal, calendar }: { source: Plan; proposal: Plan; calendar: Calendar }) {
  const impact = planImpact(source, proposal, calendar);
  const ids = [...new Set([...source.tasks, ...proposal.tasks].map(task => task.id))];
  return <section className="card"><h2>整体重排差异</h2>
    <p>来源：{source.title} · 排期参考日期：{proposal.replan?.fromDate}，具体变化见下表。确认前当前计划继续执行。</p>
    <p>保留 {proposal.tasks.filter(task => task.status === 'done').length} 项已完成任务及其耗时；原始练习记录通过引用保留。</p>
    <section aria-label="排期投入变化"><h3>投入与预算影响</h3>
      <p>总排期投入：{impact.beforeMinutes} → {impact.afterMinutes} 分钟。预算按当前目标或目标修改预览计算；已完成任务仍保留原排期占用。</p>
      {impact.days.length ? <table><thead><tr><th>日期</th><th>预算（分钟）</th><th>原投入</th><th>新投入</th><th>调整后余量</th></tr></thead>
        <tbody>{impact.days.map(day => <tr key={day.date}><td>{day.date}</td><td>{day.capacity}</td><td>{day.before}</td><td>{day.after}</td><td>{day.capacity - day.after}</td></tr>)}</tbody></table>
        : <p>每日排期投入未变化。</p>}
    </section>
    {source.title !== proposal.title && <p>计划名称：{source.title} → {proposal.title}</p>}
    {JSON.stringify(source.uncovered) !== JSON.stringify(proposal.uncovered) && <p>未覆盖项：{source.uncovered.join('、') || '无'} → {proposal.uncovered.join('、') || '无'}</p>}
    {JSON.stringify(source.milestones) !== JSON.stringify(proposal.milestones) && <details><summary>里程碑变更（原计划 / 新提案）</summary>
      <h3>原计划</h3><MilestoneList plan={source} /><h3>新提案</h3><MilestoneList plan={proposal} /></details>}
    {ids.map(id => <TaskDiff key={id} id={id} source={source} proposal={proposal} />)}
  </section>;
}
