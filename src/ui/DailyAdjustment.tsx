import type { DailyReview } from '../core/daily-review.ts';
import { dailyReplan } from '../core/daily-replan.ts';
import type { DailyWorkbench as Workbench } from '../review-workspace';

export function DailyAdjustment({ record, model }: { record: DailyReview; model: Workbench }) {
  const input = model.active && model.goal ? dailyReplan(record, model.active, model.goal, model.today) : null;
  if (!input) return null;
  return <section className="notice"><h3>下一次排期建议</h3>
    <p>依据 {record.date} 的未完成记录：{record.reason}。建议从 {input.fromDate} 起，按原优先级重新安排剩余任务。</p>
    <p>保留任务总投入、已完成记录和时间预算；未完成原因仅作参考，不自动缩减学习范围。容量或里程碑冲突时会提示调整。</p>
    <button disabled={model.busy} onClick={() => void model.adjust(input)}>生成调整草稿并审阅</button>
    <p>生成草稿不改变当前计划，需在计划页检查差异并确认启用。</p>
  </section>;
}
