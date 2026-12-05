import { suggestReviewTiming } from '../core/review-timing.ts';
import { useState } from 'react';
import type { ReviewInput } from '../core/reviews.ts';
import type { Plan } from '../core/models.ts';
import type { SavedAttempt } from '../core/progress.ts';

export function ReviewComposer({ plan, attempt, earliest, end, busy, onSave }: { plan: Plan; attempt: SavedAttempt;
  earliest: string; end: string; busy: boolean; onSave: (input: ReviewInput) => Promise<boolean> }) {
  const assessment = attempt.assessmentHistory?.at(-1);
  const suggestion = assessment ? suggestReviewTiming(attempt, assessment, earliest, end) : null;
  const [date, setDate] = useState(suggestion?.date ?? '');
  const [minutes, setMinutes] = useState(30);
  if (!assessment) return null;
  return <details><summary>根据反馈安排复测</summary><form className="form" onSubmit={event => {
    event.preventDefault(); void onSave({ planId: plan.id, expectedVersion: plan.version, attemptId: attempt.id,
      assessmentRevision: assessment.revision, earliestDate: date, minutes });
  }}>
    <p className="muted">从所选日期开始，在现有任务之外寻找可用时间。先生成提案，在计划页确认后才进入今日任务和甘特图。容量不足时需调整范围或预算。</p>
    <p aria-label="复测日期建议">{suggestion?.reason}</p>
    <p className="muted">未指定日期时采用应用默认的一、三、七天规则，可自行调整；这不是掌握判定或学习效果保证。实际日期还需经过剩余容量检查。</p>
    <label>最早复测日期<input aria-label="最早复测日期" required type="date" min={earliest} max={end} value={date} onChange={event => setDate(event.target.value)} /></label>
    <label>预计分钟<input aria-label="复测预计分钟" required type="number" min={1} max={100000} value={minutes} onChange={event => setMinutes(Number(event.target.value))} /></label>
    <button className="primary" disabled={busy || !date}>生成复测提案</button>
  </form></details>;
}
