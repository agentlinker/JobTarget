import { useState } from 'react';
import type { Interview, InterviewFollowupInput } from '../core/interviews.ts';
import type { Plan } from '../core/models.ts';
export function InterviewFollowup({ interview, questionId, plan, busy, onPropose }: { interview: Interview; questionId: string; plan: Plan; busy: boolean;
  onPropose: (input: InterviewFollowupInput) => Promise<boolean> }) {
  const [date, setDate] = useState(''), [minutes, setMinutes] = useState(30);
  const existing = plan.tasks.find(item => item.id === `interview:${interview.id}:${questionId}`);
  if (existing) return <p className="muted">已有补强任务：{existing.title}。可在计划页检查或调整。</p>;
  return <form className="form-row" onSubmit={event => { event.preventDefault(); void onPropose({ planId: plan.id, expectedVersion: plan.version,
    interviewId: interview.id, interviewVersion: interview.version, questionId, earliestDate: date, minutes }); }}>
    <label>最早开始<input aria-label="面试补强日期" type="date" required value={date} onChange={event => setDate(event.target.value)} /></label>
    <label>预计分钟<input aria-label="面试补强分钟" type="number" min={1} max={100000} required value={minutes} onChange={event => setMinutes(Number(event.target.value))} /></label>
    <button disabled={busy}>生成面试补强提案</button>
  </form>;
}
