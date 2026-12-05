import { useState } from 'react';
import type { Correction, CorrectionInput } from '../core/corrections.ts';
import type { SavedAttempt } from '../core/progress.ts';
import type { Material } from '../core/materials.ts';
export const gapLabels = { knowledge: '知识理解', expression: '表达组织', project_evidence: '项目证据' };
export function CorrectionEditor({ attempt, history, materials, busy, onSave }: { attempt: SavedAttempt; history: Correction[]; materials: Material[];
  busy: boolean; onSave: (input: CorrectionInput) => Promise<boolean> }) {
  const current = history[0], assessment = attempt.assessmentHistory?.at(-1);
  const [knowledge, setKnowledge] = useState(current?.knowledge ?? ''), [tradeoffs, setTradeoffs] = useState(current?.tradeoffs ?? '');
  const [nextQuestion, setQuestion] = useState(current?.nextQuestion ?? ''), [changedConditions, setConditions] = useState(current?.changedConditions ?? '');
  const [gapTypes, setGaps] = useState<CorrectionInput['gapTypes']>(current?.gapTypes ?? []), [sources, setSources] = useState<CorrectionInput['sources']>(current?.sources ?? []);
  const [reason, setReason] = useState(current ? '' : '根据反馈补强');
  if (!assessment) return null;
  return <details><summary>纠错工作单{current ? ` · v${current.revision}` : ''}</summary>
    <p className="muted">先核对反馈，再整理自己的理解。工作单是个人学习记录，不会提升能力状态；下一次仍需独立作答和评估。</p>
    {current && current.assessmentRevision !== assessment.revision && <p className="notice">评估已更新，请按最新反馈修订工作单后再安排复测。</p>}
    <form className="form" onSubmit={event => { event.preventDefault(); void onSave({ attemptId: attempt.id, assessmentRevision: assessment.revision,
      expectedRevision: current?.revision ?? 0, knowledge, tradeoffs, nextQuestion, changedConditions, gapTypes, sources, reason }); }}>
      <fieldset><legend>需要补强的缺口</legend>{(Object.keys(gapLabels) as Array<keyof typeof gapLabels>).map(key => <label className="check" key={key}>
        <input type="checkbox" aria-label={`缺口 ${gapLabels[key]}`} checked={gapTypes.includes(key)} onChange={event => setGaps(event.target.checked ? [...gapTypes, key] : gapTypes.filter(item => item !== key))} />{gapLabels[key]}</label>)}</fieldset>
      <label>这次回答要讲清的要点<textarea aria-label="纠错回答要点" required value={knowledge} onChange={event => setKnowledge(event.target.value)} placeholder="知识题可以解释概念，经历题可以写当时的判断、本人行动与依据。" /></label>
      <label>当时怎么决定，还有什么选择<textarea aria-label="纠错决策与选择" required value={tradeoffs} onChange={event => setTradeoffs(event.target.value)} placeholder="当时考虑了哪些做法？哪条事实影响了选择？" /></label>
      <CorrectionSources sources={sources} materials={materials} onChange={setSources} />
      <label>下一次变式问题<textarea aria-label="纠错变式问题" required value={nextQuestion} onChange={event => setQuestion(event.target.value)} /></label>
      <label>这次改变了什么条件<textarea aria-label="纠错条件变化" required value={changedConditions} onChange={event => setConditions(event.target.value)} placeholder="例如预算减半、规模扩大、限制条件改变；只换措辞不算新场景。" /></label>
      <label>保存原因<input aria-label="纠错保存原因" required value={reason} onChange={event => setReason(event.target.value)} /></label>
      <button disabled={busy || !gapTypes.length} className="primary">保存纠错工作单</button>
    </form>
    <CorrectionHistory history={history} materials={materials} />
  </details>;
}
function CorrectionSources({ sources, materials, onChange }: { sources: CorrectionInput['sources']; materials: Material[]; onChange: (items: CorrectionInput['sources']) => void }) {
  const latest = materials.filter(item => !materials.some(other => other.id === item.id && other.version > item.version));
  return <section><p>引用材料（可选；未引用的内容仅是自己的归纳）</p>{sources.map((source, index) => <div className="form" key={index}>
    <label>材料<select aria-label={`纠错引用材料 ${index + 1}`} value={`${source.materialId}:${source.version}`} onChange={event => {
      const item = latest.find(value => `${value.id}:${value.version}` === event.target.value)!;
      onChange(sources.map((value, i) => i === index ? { materialId: item.id, version: item.version, quote: '' } : value));
    }}>{!latest.some(item => item.id === source.materialId && item.version === source.version) && <option value={`${source.materialId}:${source.version}`}>旧材料 v{source.version}，请选择最新版</option>}
      {latest.map(item => <option key={item.id} value={`${item.id}:${item.version}`}>{item.title} v{item.version}</option>)}</select></label>
    <label>逐字引用<textarea aria-label={`纠错引用原文 ${index + 1}`} required value={source.quote} onChange={event => onChange(sources.map((value, i) => i === index ? { ...value, quote: event.target.value } : value))} /></label>
    <button type="button" onClick={() => onChange(sources.filter((_, i) => i !== index))}>移除此引用</button>
  </div>)}<button type="button" disabled={!latest.length || sources.length >= 5} onClick={() => onChange([...sources, { materialId: latest[0]!.id, version: latest[0]!.version, quote: '' }])}>添加材料依据</button></section>;
}

export function CorrectionHistory({ history, materials }: { history: Correction[]; materials: Material[] }) {
  return <>
    {history.length > 0 && <details><summary>工作单历史 · {history.length} 版</summary>{history.map(item => <article key={item.revision} className="attempt">
      <strong>v{item.revision} · 依据评估 v{item.assessmentRevision}</strong><p>{item.reason}</p><p className="preserve">{item.knowledge}</p><p className="preserve">{item.tradeoffs}</p>
      <p>{item.gapTypes.map(key => gapLabels[key]).join('、')} · {item.nextQuestion}</p><p>{item.changedConditions}</p>
      {item.sources.map((source, index) => <blockquote key={index}>{materials.find(material => material.id === source.materialId)?.title ?? source.materialId} v{source.version}：{source.quote}</blockquote>)}
    </article>)}</details>}
  </>;
}
