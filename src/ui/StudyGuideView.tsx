import { StudyGuideEditor } from './StudyGuideEditor.tsx';
import type { StudyGuideRevisionInput } from '../core/study-guides.ts';
import { useState } from 'react';
import type { StudyGuide } from '../core/study-guides.ts';
import type { Material } from '../core/materials.ts';
import type { SavedAttempt } from '../core/progress.ts';
export function StudyGuideView({ guides, materials, attempts, onQuestion, onHint, planVersion, busy, onRevise }: { guides: StudyGuide[]; materials: Material[]; attempts: SavedAttempt[];
  planVersion: number; busy: boolean; onRevise: (input: StudyGuideRevisionInput) => Promise<boolean>;
  onQuestion: (question: string, guideId: string) => void; onHint: () => void }) {
  const [selected, setSelected] = useState('');
  const [editing, setEditing] = useState(false);
  const guide = guides.find(item => item.id === selected) ?? guides[0];
  return <section className="notice"><strong>训练前导学</strong>
    {!guide ? <p className="muted">请在准备教练中指定当前任务，请它结合材料生成导学。也可以直接填写问题，先做诊断。</p> : <>
      <label>导学版本<select aria-label="导学版本" value={guide.id} onChange={event => { setSelected(event.target.value); setEditing(false); }}>{guides.map(item => <option key={item.id} value={item.id}>{item.title} · {item.manualRevision ? '人工修订' : item.modelRun.modelId} · {new Date(item.createdAt).toLocaleTimeString()}</option>)}</select></label>
      {guide.manualRevision && <p>人工修订依据：{guide.manualRevision.reason}。原始模型来源保留。</p>}
      {guide.id === guides[0]?.id && <button type="button" disabled={busy} onClick={() => { setEditing(true); onHint(); }}>修订最新导学</button>}
      {editing && <StudyGuideEditor key={guide.id} guide={guide} materials={materials} planVersion={planVersion} busy={busy}
        onCancel={() => setEditing(false)} onSave={async input => {
          const saved = await onRevise(input);
          if (saved) { setSelected(''); setEditing(false); }
          return saved;
        }} />}
      <StudyGuideContent key={guide.id} guide={guide} materials={materials} answered={attempts.some(item => item.guideId === guide.id)} onQuestion={onQuestion} onHint={onHint} />
    </>}
  </section>;
}
function StudyGuideContent({ guide, materials, answered, onQuestion, onHint }: { guide: StudyGuide; materials: Material[]; answered: boolean;
  onQuestion: (question: string, guideId: string) => void; onHint: () => void }) {
  const [practicing, setPracticing] = useState(false), [showRubric, setRubric] = useState(false);
  const stale = guide.sources.some(source => !materials.some(item => item.id === source.materialId && item.version === source.version)
    || materials.some(item => item.id === source.materialId && item.version > source.version));
  return <div><p className="muted">导学内容需核对引用与推理。阅读不代表掌握。收起内容后用自己的话回答；作答期间查阅资料须标记提示。也可直接开始作答，检验已有理解。</p>
    {stale && <p className="notice">材料已更新，请按最新材料重新生成导学；已保存的作答仍保留原来源。</p>}
    {!practicing && <div><h3>回答要点与适用场景</h3>{guide.outline.map((item, index) => <GuideSection key={index} item={item} />)}
      <h3>选择、取舍与边界</h3>{guide.tradeoffs.length ? guide.tradeoffs.map((item, index) => <GuideSection key={index} item={item} />) : <p>材料中未整理出可支持的方案对比，不强凑争论。</p>}
      {guide.unknowns.length > 0 && <><h3>尚未覆盖或待核实</h3><ul>{guide.unknowns.map((item, index) => <li key={index}>{item}</li>)}</ul></>}
      <details><summary>材料原文与版本</summary>{guide.sources.map((source, index) => <blockquote key={index}>[{index + 1}] {materials.find(item => item.id === source.materialId)?.title ?? source.materialId} v{source.version}：{source.quote}</blockquote>)}</details>
    </div>}
    <p><strong>验证问题：</strong>{guide.question}</p>
    <div className="button-row">
      <button type="button" className="primary" disabled={stale} onClick={() => { setPracticing(true); setRubric(false); onQuestion(guide.question, guide.id); }}>收起导学，独立作答</button>
      {practicing && <button type="button" onClick={() => { setPracticing(false); onHint(); }}>返回导学并标记使用提示</button>}
      <button type="button" disabled={!answered} onClick={() => { setRubric(true); onHint(); }}>作答后查看对照要点</button>
    </div>
    {!answered && <p className="muted">保存这份导学题目的原始回答后，才能展开对照要点。</p>}
    {showRubric && <div><p>对照要点是导学建议，不是权威评分。核对原答后记录反馈，并用纠错工作单安排下一次变式。</p><ul>{guide.rubric.map((item, index) => <li key={index}>{item}</li>)}</ul></div>}
  </div>;
}
function GuideSection({ item }: { item: StudyGuide['outline'][number] }) {
  return <article><h4>{item.title}</h4><p className="preserve">{item.explanation}</p><p className="preserve">场景 / 约束：{item.application}</p><small>材料依据：{item.sourceIndexes.map(index => `[${index + 1}]`).join('、')}</small></article>;
}
export function StudyGuideEvidence({ guide }: { guide?: StudyGuide }) {
  if (!guide) return null;
  return <details><summary>作答导学来源 · {guide.title}</summary><p>模型配置：{guide.modelRun.modelId} · 生成于 {new Date(guide.createdAt).toLocaleString()}</p>
    {guide.sources.map((source, index) => <blockquote key={index}>材料 {source.materialId} v{source.version}：{source.quote}</blockquote>)}</details>;
}
