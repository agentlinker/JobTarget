import type { DiagnosticProposal } from '../core/diagnostic-proposals.ts';
import { useState } from 'react';
import type { Diagnostic, DiagnosticInput } from '../core/diagnostics.ts';
import type { Material } from '../core/materials.ts';
export function DiagnosticEditor({ goalId, initial, materials, busy, onSave, onCancel, proposal }: { goalId: string; initial?: Diagnostic; proposal?: DiagnosticProposal; materials: Material[]; busy: boolean;
  onSave: (input: DiagnosticInput) => Promise<boolean>; onCancel: () => void }) {
  const blank = (): DiagnosticInput['items'][number] => ({ id: crypto.randomUUID(), topicId: '', requirement: '', target: 'independent', selfReport: 'unknown', selfEvidence: '', sourceNote: '', source: null, question: '' });
  const [items, setItems] = useState(proposal?.items ?? initial?.items ?? [blank()]), [reason, setReason] = useState(proposal ? '核对模型草案并补充个人现状' : initial ? '' : '初始诊断');
  return <form className="card form" onSubmit={event => { event.preventDefault(); void onSave({ goalId, expectedVersion: proposal?.expectedVersion ?? initial?.version ?? 0, ...(proposal ? { proposalId: proposal.id } : {}), reason, items }).then(saved => { if (saved) onCancel(); }); }}>
    <h2>{proposal ? '审阅模型诊断草案' : '梳理岗位要求与当前差距'}</h2>{proposal && <p className="notice">模型配置 {proposal.modelRun.modelId}。请检查引用、要求和问题，补充真实自述。保存后替换当前诊断清单，旧版保留；此步骤不会启用计划。</p>}<p className="muted">先挑少量关键主题。自述不会直接变成能力证据；诊断题应能检验解释、约束和取舍。没有材料时注明来源，不补造岗位要求。</p>
    {items.map((item, index) => <DiagnosticFields key={item.id} item={item} index={index} materials={materials}
      onChange={updated => setItems(items.map((value, i) => i === index ? updated : value))} onRemove={() => setItems(items.filter((_, i) => i !== index))} />)}
    <button type="button" disabled={items.length >= 20} onClick={() => setItems([...items, blank()])}>添加诊断主题</button>
    <label>修订原因<input aria-label="诊断修订原因" required maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} /></label>
    <div className="button-row"><button type="button" disabled={busy} onClick={onCancel}>取消</button><button className="primary" disabled={busy || !items.length}>保存诊断</button></div>
  </form>;
}
function DiagnosticFields({ item, index, materials, onChange, onRemove }: { item: DiagnosticInput['items'][number]; index: number; materials: Material[];
  onChange: (item: DiagnosticInput['items'][number]) => void; onRemove: () => void }) {
  return <fieldset className="form"><legend>诊断主题 {index + 1}</legend>
    <label>能力主题<input aria-label={`诊断主题 ${index + 1}`} required maxLength={200} value={item.topicId} onChange={event => onChange({ ...item, topicId: event.target.value })} /></label>
    <label>岗位要求<textarea aria-label={`诊断要求 ${index + 1}`} required maxLength={2000} value={item.requirement} onChange={event => onChange({ ...item, requirement: event.target.value })} /></label>
    <div className="form-row"><label>目标深度<select value={item.target} onChange={event => onChange({ ...item, target: event.target.value as typeof item.target })}><option value="independent">能够独立解释</option><option value="transfer">能够应对变式与场景变化</option></select></label>
      <label>当前自述<select aria-label={`诊断自述 ${index + 1}`} value={item.selfReport} onChange={event => onChange({ ...item, selfReport: event.target.value as typeof item.selfReport })}><option value="unknown">不确定</option><option value="needs_practice">需要补强</option><option value="familiar">自述熟悉</option></select></label></div>
    <label>自述依据<textarea maxLength={2000} value={item.selfEvidence} onChange={event => onChange({ ...item, selfEvidence: event.target.value })} /></label>
    <label>引用材料<select aria-label={`诊断材料 ${index + 1}`} value={item.source?.materialId ?? ''} onChange={event => {
      const material = materials.find(value => value.id === event.target.value); onChange({ ...item, source: material ? { materialId: material.id, version: material.version, quote: '' } : null });
    }}><option value="">无材料引用，填写来源说明</option>{materials.map(material => <option key={material.id} value={material.id}>{material.title} · v{material.version}</option>)}</select></label>
    {item.source && <label>引用原文<textarea aria-label={`诊断引用 ${index + 1}`} required maxLength={2000} value={item.source.quote} onChange={event => onChange({ ...item, source: { ...item.source!, quote: event.target.value } })} /></label>}
    <label>来源与优先准备理由<input aria-label={`诊断来源说明 ${index + 1}`} required maxLength={1000} value={item.sourceNote} onChange={event => onChange({ ...item, sourceNote: event.target.value })} /></label>
    <label>用于验证的具体问题<textarea aria-label={`诊断问题 ${index + 1}`} required maxLength={2000} value={item.question} onChange={event => onChange({ ...item, question: event.target.value })} /></label>
    <button type="button" onClick={onRemove}>移除诊断主题 {index + 1}</button>
  </fieldset>;
}
