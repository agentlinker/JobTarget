import { useState } from 'react';
import type { StudyGuide, StudyGuideRevisionInput } from '../core/study-guides.ts';
import type { Material } from '../core/materials.ts';

type Content = StudyGuideRevisionInput['content'];
export function StudyGuideEditor({ guide, materials, planVersion, busy, onSave, onCancel }: {
  guide: StudyGuide; materials: Material[]; planVersion: number; busy: boolean;
  onSave: (input: StudyGuideRevisionInput) => Promise<boolean>; onCancel: () => void;
}) {
  const [content, setContent] = useState<Content>({ title: guide.title, sources: guide.sources, outline: guide.outline,
    tradeoffs: guide.tradeoffs, unknowns: guide.unknowns, question: guide.question, rubric: guide.rubric });
  const [reason, setReason] = useState('');
  const latest = materials.filter(item => !materials.some(other => other.id === item.id && other.version > item.version));
  const patch = (value: Partial<Content>) => setContent(previous => ({ ...previous, ...value }));
  return <fieldset disabled={busy} className="stack"><legend>修订导学内容</legend>
    <p>保存为新版本，原导学和原作答不变。编辑会展示对照要点，本次作答须如实标记使用提示。</p>
    <label>标题<input aria-label="修订导学标题" maxLength={200} value={content.title} onChange={event => patch({ title: event.target.value })} /></label>
    {(['outline', 'tradeoffs'] as const).map(kind => <GuideSections key={kind} title={kind === 'outline' ? '回答要点' : '选择与取舍'}
      sections={content[kind]} count={content.sources.length} onChange={items => patch({ [kind]: items })} />)}
    <h4>材料引用</h4>{content.sources.map((source, index) => <div key={index}>
      <label>依据 [{index + 1}]<select value={source.materialId + ':' + source.version} onChange={event => {
        const material = latest.find(item => item.id + ':' + item.version === event.target.value)!;
        patch({ sources: content.sources.map((item, i) => i === index ? { ...item, materialId: material.id, version: material.version } : item) });
      }}>{!latest.some(item => item.id === source.materialId && item.version === source.version) && <option value={source.materialId + ':' + source.version}>旧材料 v{source.version}（请更新）</option>}
        {latest.map(item => <option key={item.id} value={item.id + ':' + item.version}>{item.title} v{item.version}</option>)}</select></label>
      <label>逐字引用<textarea maxLength={2000} value={source.quote} onChange={event => patch({ sources: content.sources.map((item, i) => i === index ? { ...item, quote: event.target.value } : item) })} /></label>
    </div>)}
    <label>待核实项（每行一项）<textarea value={content.unknowns.join('\n')} onChange={event => patch({ unknowns: event.target.value.split('\n') })} /></label>
    <label>验证问题<textarea aria-label="修订导学问题" maxLength={5000} value={content.question} onChange={event => patch({ question: event.target.value })} /></label>
    <label>作答后对照要点（每行一项）<textarea value={content.rubric.join('\n')} onChange={event => patch({ rubric: event.target.value.split('\n') })} /></label>
    <label>修订原因<input aria-label="导学修订原因" maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} /></label>
    <div className="button-row"><button type="button" className="primary" disabled={!reason.trim()} onClick={() => void onSave({ sourceGuideId: guide.id, expectedPlanVersion: planVersion, reason,
      content: { ...content, unknowns: content.unknowns.map(item => item.trim()).filter(Boolean), rubric: content.rubric.map(item => item.trim()).filter(Boolean) } })}>保存导学修订</button>
      <button type="button" onClick={onCancel}>取消修订</button></div>
  </fieldset>;
}

function GuideSections({ title, sections, count, onChange }: { title: string; sections: Content['outline']; count: number; onChange: (items: Content['outline']) => void }) {
  const edit = (index: number, value: Partial<Content['outline'][number]>) => onChange(sections.map((item, i) => i === index ? { ...item, ...value } : item));
  return <section><h4>{title}</h4>{sections.map((item, index) => <fieldset key={index}><legend>{title} {index + 1}</legend>
    <label>小节标题<input maxLength={200} value={item.title} onChange={event => edit(index, { title: event.target.value })} /></label>
    <label>解释<textarea maxLength={3000} value={item.explanation} onChange={event => edit(index, { explanation: event.target.value })} /></label>
    <label>适用场景与约束<textarea maxLength={2000} value={item.application} onChange={event => edit(index, { application: event.target.value })} /></label>
    <div>材料依据：{Array.from({ length: count }, (_, sourceIndex) => <label key={sourceIndex}><input type="checkbox" checked={item.sourceIndexes.includes(sourceIndex)}
      onChange={event => edit(index, { sourceIndexes: event.target.checked ? [...item.sourceIndexes, sourceIndex] : item.sourceIndexes.filter(i => i !== sourceIndex) })} />[{sourceIndex + 1}]</label>)}</div>
    <button type="button" onClick={() => onChange(sections.filter((_, i) => i !== index))}>移除此节</button>
  </fieldset>)}
    <button type="button" onClick={() => onChange([...sections, { title: '', explanation: '', application: '', sourceIndexes: [0] }])}>添加{title}</button>
  </section>;
}
