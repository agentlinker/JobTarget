import { useState } from 'react';
import type { Project, ProjectFact, ProjectInput } from '../core/projects.ts';
import { ProjectFactFields } from './ProjectFacts.tsx';

function blankFact(): ProjectFact { return { id: crypto.randomUUID(), kind: 'context', statement: '', status: 'stated', source: '本人补充', evidence: '' }; }
export function ProjectEditor({ goalId, project, busy, onSave, onCancel }: { goalId: string; project?: Project; busy: boolean;
  onSave: (input: ProjectInput) => Promise<boolean>; onCancel: () => void }) {
  const [title, setTitle] = useState(project?.title ?? '');
  const [facts, setFacts] = useState(project?.facts ?? [blankFact()]);
  const [reason, setReason] = useState(project ? '' : '首次整理');
  return <form className="card form" onSubmit={event => { event.preventDefault();
    void onSave({ goalId, projectId: project?.id ?? null, expectedVersion: project?.version ?? 0, title, facts, changeReason: reason }).then(saved => { if (saved) onCancel(); });
  }}><h2>{project ? '修订项目事实' : '整理一个项目'}</h2><p className="muted">区分自己负责的工作和团队成果。工作、实习或校园活动均可；说明你当时做了什么决定、依据是什么；指标缺乏依据时标记待核实，不补造数字。“已记录依据”不代表系统已核实。</p>
    <label>项目名称<input aria-label="项目名称" required maxLength={200} value={title} onChange={event => setTitle(event.target.value)} /></label>
    {facts.map((fact, index) => <ProjectFactFields key={fact.id} fact={fact} index={index} onChange={updated => setFacts(facts.map(item => item.id === fact.id ? updated : item))} onRemove={() => setFacts(facts.filter(item => item.id !== fact.id))} />)}
    <button type="button" disabled={facts.length >= 50} onClick={() => setFacts([...facts, blankFact()])}>添加项目事实</button>
    <label>修订原因<input aria-label="项目修订原因" required maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} /></label>
    <div className="button-row"><button type="button" disabled={busy} onClick={onCancel}>取消</button><button className="primary" disabled={busy || !facts.length}>保存项目版本</button></div>
  </form>;
}
