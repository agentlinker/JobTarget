import type { ProjectFact } from '../core/projects.ts';
export const factKinds = { context: '背景与约束', personal: '个人贡献', team: '团队工作', decision: '做过的决定与取舍', outcome: '结果与指标' };
export const factStatuses = { stated: '本人陈述', evidenced: '已记录依据', unknown: '待核实' };
export function ProjectFacts({ facts }: { facts: ProjectFact[] }) {
  return <div>{facts.map(fact => <article className="attempt" key={fact.id}><strong>{factKinds[fact.kind]} · {factStatuses[fact.status]}</strong>
    <p className="preserve">{fact.statement}</p><p className="muted">来源：{fact.source}</p>{fact.evidence && <blockquote className="preserve">{fact.evidence}</blockquote>}</article>)}</div>;
}
export function ProjectFactFields({ fact, index, onChange, onRemove }: { fact: ProjectFact; index: number; onChange: (fact: ProjectFact) => void; onRemove: () => void }) {
  return <fieldset className="form"><legend>事实 {index + 1}</legend><div className="form-row">
    <label>分类<select aria-label={`事实分类 ${index + 1}`} value={fact.kind} onChange={event => onChange({ ...fact, kind: event.target.value as ProjectFact['kind'] })}>
      {Object.entries(factKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    <label>依据状态<select aria-label={`事实状态 ${index + 1}`} value={fact.status} onChange={event => onChange({ ...fact, status: event.target.value as ProjectFact['status'] })}>
      {Object.entries(factStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label></div>
    <label>事实或待核实问题<textarea aria-label={`项目事实 ${index + 1}`} required maxLength={5000} value={fact.statement} onChange={event => onChange({ ...fact, statement: event.target.value })} /></label>
    <label>来源<input aria-label={`事实来源 ${index + 1}`} required maxLength={2000} value={fact.source} onChange={event => onChange({ ...fact, source: event.target.value })} /></label>
    <label>依据原文或记录<textarea aria-label={`事实依据 ${index + 1}`} required={fact.status === 'evidenced'} maxLength={5000} value={fact.evidence} onChange={event => onChange({ ...fact, evidence: event.target.value })} /></label>
    <button type="button" onClick={onRemove}>移除事实 {index + 1}</button>
  </fieldset>;
}
