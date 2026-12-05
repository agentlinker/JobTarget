import type { GoalUpdateInput, GoalUpdatePreview } from '../core/goal-updates.ts';
import { ReplanPreview } from './ReplanPreview.tsx';

export function GoalChanges({ input, preview }: { input: GoalUpdateInput; preview: GoalUpdatePreview }) {
  const before = preview.before, after = input.goal;
  const rows = [
    ['目标', before.name, after.name], ['目标描述', before.description, after.description], ['时区', before.timezone, after.timezone],
    ['开始日期', before.calendar?.startDate, after.calendar?.startDate], ['目标日期', before.calendar?.endDate, after.calendar?.endDate],
    ['每周分钟（日→六）', before.calendar?.weeklyMinutes.join(' / '), after.calendar?.weeklyMinutes.join(' / ')],
    ['例外日期', Object.entries(before.calendar?.exceptions ?? {}).sort().map(([date, minutes]) => `${date}: ${minutes}分钟`).join('\n'),
      Object.entries(after.calendar?.exceptions ?? {}).sort().map(([date, minutes]) => `${date}: ${minutes}分钟`).join('\n')],
  ].filter(row => row[1] !== row[2]);
  return <div className="stack goal-changes"><section className="card"><h2>确认目标修改</h2>
    <table><thead><tr><th>项目</th><th>修改前</th><th>修改后</th></tr></thead><tbody>{rows.map(([name, old, next]) =>
      <tr key={name}><th>{name}</th><td className="preserve">{old || '未填写'}</td><td className="preserve">{next || '未填写'}</td></tr>)}</tbody></table>
    <p>{preview.replanned ? '确认后同时更新预算并启用下方新排期，原计划归档，进度和原始作答保留。' : '此次不改变当前计划的任务日期。'}已有草稿会因目标版本变化而失效。</p>
    {before.timezone !== after.timezone && <p>时区改变会影响“今天”的计算，不会平移既有任务日期。</p>}
  </section>
  {preview.replanned && preview.sourcePlan && after.calendar && <ReplanPreview calendar={after.calendar} source={preview.sourcePlan} proposal={{ ...preview.sourcePlan,
    status: 'draft', tasks: preview.tasks!, replan: { sourcePlanId: preview.sourcePlan.id, sourceVersion: preview.sourcePlan.version, fromDate: input.fromDate } }} />}
  </div>;
}
