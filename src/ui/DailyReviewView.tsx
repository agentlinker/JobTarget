import { DailyAdjustment } from './DailyAdjustment.tsx';
import { useEffect, useState } from 'react';
import type { DailyReview } from '../core/daily-review.ts';
import { savedDays,type DailyWorkbench as Workbench } from '../review-workspace';

export function DailyReviewView({ model }: { model: Workbench }) {
  const goal = model.goal!;
  const [date, setDate] = useState(model.today > goal.calendar!.endDate ? goal.calendar!.endDate : model.today);
  const [rows, setRows] = useState<DailyReview[] | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let live = true;
    setError('');
    void savedDays(goal.id).then(value => { if (live) setRows(value); })
      .catch(() => { if (live) { setRows(null); setError('每日记录读取失败，请重试'); } });
    return () => { live = false; };
  }, [goal.id, goal.version, retry]);
  const history = rows?.filter(row => row.date === date) ?? [];
  const current = history[0];
  return <section className="card stack" aria-label="每日复习记录"><h2>每日复习记录</h2>
    <p className="muted">记录这一天的总投入，不累加到任务耗时，也不代表任务完成或能力通过。预计投入取首次保存时的计划排期。</p>
    <label>记录日期<input aria-label="记录日期" type="date" value={date} min={goal.calendar!.startDate}
      max={model.today < goal.calendar!.endDate ? model.today : goal.calendar!.endDate} onChange={event => setDate(event.target.value)} /></label>
    {error ? <p role="alert">{error}<button onClick={() => setRetry(value => value + 1)}>重新读取每日记录</button></p>
      : rows === null ? <p>正在读取每日记录…</p>
      : <DailyReviewForm key={date + ':' + (current?.revision ?? 0)} model={model} date={date} current={current} />}
    {current && <DailyAdjustment record={current} model={model} />}
    {history.length > 0 && <details><summary>当日记录历史（{history.length} 版）</summary>
      <ul>{history.map(row => <li key={row.revision}>v{row.revision} · 预计 {row.plannedMinutes} 分钟 / 实际 {row.actualMinutes} 分钟
        · {row.hasUnfinished ? '有未完成：' + row.reason : '无未完成'}{!row.hasUnfinished && row.reason ? ' · ' + row.reason : ''}</li>)}</ul></details>}
  </section>;
}

function DailyReviewForm({ model, date, current }: { model: Workbench; date: string; current?: DailyReview }) {
  const [minutes, setMinutes] = useState(current?.actualMinutes ?? 0);
  const [unfinished, setUnfinished] = useState(current?.hasUnfinished ?? false);
  const [reason, setReason] = useState(current?.reason ?? '');
  const planned = current?.plannedMinutes ?? model.active?.tasks.filter(task => !['skipped', 'cancelled'].includes(task.status))
    .flatMap(task => task.allocations).filter(item => item.date === date).reduce((sum, item) => sum + item.minutes, 0) ?? 0;
  return <form className="stack" onSubmit={event => { event.preventDefault(); void model.save({
    goalId: model.goal!.id, date, expectedRevision: current?.revision ?? 0, actualMinutes: minutes, hasUnfinished: unfinished, reason,
  }); }}>
    <p>预计 {planned} 分钟 · {current ? '已记录' : '填写后保存'}实际 {minutes} 分钟 · 差额 {minutes - planned} 分钟</p>
    <label>实际投入（分钟）<input aria-label="每日实际分钟" type="number" min="0" max="1440" required value={minutes} onChange={event => setMinutes(Number(event.target.value))} /></label>
    <label><input aria-label="当天有未完成" type="checkbox" checked={unfinished} onChange={event => setUnfinished(event.target.checked)} />当天有未完成的安排</label>
    <label>{unfinished ? '未完成原因（必填）' : '补充说明'}<textarea aria-label="每日未完成原因" required={unfinished} maxLength={2000} value={reason} onChange={event => setReason(event.target.value)} /></label>
    <button disabled={model.busy || !date || date > model.today}>{current ? '保存每日记录修订' : '保存每日记录'}</button>
  </form>;
}
