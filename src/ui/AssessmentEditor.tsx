import { useState } from 'react';
import type { AssessmentInput } from '../core/assessments.ts';
import type { SavedAttempt } from '../core/progress.ts';

export const capabilityLabels = { unverified: '尚未验证', needs_prompt: '需要补强或提示', independent: '可独立回答', transfer: '可应对变式' };
export function AssessmentEditor({ attempt, busy, onSave }: { attempt: SavedAttempt; busy: boolean; onSave: (input: AssessmentInput) => Promise<boolean> }) {
  const latest = attempt.assessmentHistory?.at(-1);
  const [source, setSource] = useState<'self' | 'manual'>('self');
  const [sourceDetail, setSourceDetail] = useState('本人自评');
  const [level, setLevel] = useState<AssessmentInput['level']>(latest?.level ?? 'needs_prompt');
  const [evidence, setEvidence] = useState(latest?.evidence ?? '');
  const [rationale, setRationale] = useState(latest?.rationale ?? '');
  const [feedback, setFeedback] = useState(latest?.feedback ?? '');
  const [gaps, setGaps] = useState(latest?.gaps.join('\n') ?? '');
  const [review, setReview] = useState(latest?.nextReviewDate ?? '');
  const [reason, setReason] = useState(latest ? '' : '首次评估');
  return <details><summary>{latest ? '修订这次评估' : '记录评估反馈'}</summary>
    <form className="form" onSubmit={event => { event.preventDefault(); void onSave({ attemptId: attempt.id, expectedRevision: latest?.revision ?? 0,
      source, sourceDetail, level, evidence, rationale, feedback, gaps: gaps.split('\n').map(item => item.trim()).filter(Boolean), nextReviewDate: review || null, correctionReason: reason }); }}>
      <p className="muted">引用原答作为依据。自评单独记录；“人工反馈”用于记录真实他人反馈，填写来源。修改会保留旧版本。</p>
      <div className="form-row"><label>评估来源<select aria-label="评估来源" value={source} onChange={event => { const value = event.target.value as typeof source; setSource(value); setSourceDetail(value === 'self' ? '本人自评' : ''); }}>
        <option value="self">本人自评</option><option value="manual">人工反馈</option></select></label>
        <label>具体来源<input aria-label="反馈来源" required maxLength={1000} value={sourceDetail} onChange={event => setSourceDetail(event.target.value)} /></label>
        <label>判断<select aria-label="能力判断" value={level} onChange={event => setLevel(event.target.value as typeof level)}>
          {(['needs_prompt', 'independent', 'transfer'] as const).map(value => <option key={value} value={value}>{capabilityLabels[value]}</option>)}</select></label></div>
      <label>原答证据（逐字引用）<textarea aria-label="评估原答证据" required maxLength={10000} value={evidence} onChange={event => setEvidence(event.target.value)} /></label>
      <label>判断依据<textarea aria-label="评估判断依据" required maxLength={5000} value={rationale} onChange={event => setRationale(event.target.value)} /></label>
      <label>反馈与改进建议<textarea aria-label="评估反馈" required maxLength={10000} value={feedback} onChange={event => setFeedback(event.target.value)} /></label>
      <label>薄弱项（每行一项）<textarea aria-label="评估薄弱项" value={gaps} onChange={event => setGaps(event.target.value)} /></label>
      <div className="form-row"><label>建议复测日期<input aria-label="建议复测日期" type="date" value={review} onChange={event => setReview(event.target.value)} /></label>
        <label>本次记录或修订原因<input aria-label="评估修订原因" required maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} /></label></div>
      <button disabled={busy} className="primary">保存评估版本</button>
    </form>
  </details>;
}
