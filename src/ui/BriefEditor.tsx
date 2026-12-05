import { useState } from 'react';
import type { BriefRevisionInput, Project, ProjectBrief } from '../core/projects.ts';
export function BriefEditor({ brief, project, busy, onSave, onCancel }: { brief: ProjectBrief; project: Project; busy: boolean;
  onSave: (input: BriefRevisionInput) => Promise<boolean>; onCancel: () => void }) {
  const [sections, setSections] = useState(brief.sections), [followups, setFollowups] = useState(brief.followups), [reason, setReason] = useState('');
  return <form className="card form" onSubmit={event => { event.preventDefault();
    void onSave({ goalId: brief.goalId, sourceBriefId: brief.id, projectVersion: brief.projectVersion, sections, followups, reason }).then(saved => { if (saved) onCancel(); });
  }}><h3>人工修订表达草稿</h3><p className="muted">另存新稿并保留原稿。修订表达不会修改项目事实；若事实有误，先修订事实并重新生成草稿。</p>
    {sections.map((section, index) => <fieldset className="form" key={index}><legend>表达段落 {index + 1}</legend>
      <label>标题<input aria-label={`表达标题 ${index + 1}`} required maxLength={200} value={section.heading} onChange={event => setSections(sections.map((item, i) => i === index ? { ...item, heading: event.target.value } : item))} /></label>
      <label>表达内容<textarea aria-label={`表达内容 ${index + 1}`} required maxLength={3000} value={section.text} onChange={event => setSections(sections.map((item, i) => i === index ? { ...item, text: event.target.value } : item))} /></label>
      <FactChoices project={project} selected={section.factIds} allowUnknown={false} onChange={factIds => setSections(sections.map((item, i) => i === index ? { ...item, factIds } : item))} />
      <button type="button" onClick={() => setSections(sections.filter((_, i) => i !== index))}>移除段落 {index + 1}</button>
    </fieldset>)}
    <button type="button" disabled={sections.length >= 12} onClick={() => setSections([...sections, { heading: '', text: '', factIds: [] }])}>添加表达段落</button>
    {followups.map((followup, index) => <fieldset className="form" key={index}><legend>追问 {index + 1}</legend>
      <label>问题<textarea aria-label={`表达追问 ${index + 1}`} required maxLength={1000} value={followup.question} onChange={event => setFollowups(followups.map((item, i) => i === index ? { ...item, question: event.target.value } : item))} /></label>
      <FactChoices project={project} selected={followup.factIds} allowUnknown onChange={factIds => setFollowups(followups.map((item, i) => i === index ? { ...item, factIds } : item))} />
      <button type="button" onClick={() => setFollowups(followups.filter((_, i) => i !== index))}>移除追问 {index + 1}</button>
    </fieldset>)}
    <button type="button" disabled={followups.length >= 20} onClick={() => setFollowups([...followups, { question: '', factIds: [] }])}>添加表达追问</button>
    <label>修订原因<input aria-label="表达修订原因" required maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} /></label>
    <div className="button-row"><button type="button" disabled={busy} onClick={onCancel}>取消修订</button><button className="primary" disabled={busy || !sections.length || [...sections, ...followups].some(item => !item.factIds.length)}>另存修订稿</button></div>
  </form>;
}
function FactChoices({ project, selected, allowUnknown, onChange }: { project: Project; selected: string[]; allowUnknown: boolean; onChange: (ids: string[]) => void }) {
  return <div><strong>引用事实（至少一项）</strong>{project.facts.filter(fact => allowUnknown || fact.status !== 'unknown').map(fact =>
    <label className="check" key={fact.id}><input type="checkbox" checked={selected.includes(fact.id)} onChange={event => onChange(event.target.checked ? [...selected, fact.id] : selected.filter(id => id !== fact.id))} />
      {fact.statement} · {fact.status === 'unknown' ? '待核实' : '用户记录'}</label>)}</div>;
}
