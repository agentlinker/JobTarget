import type { ProjectPracticeActions } from './ProjectPracticeComposer.tsx';
import { useState } from 'react';
import type { BriefRevisionInput, Project, ProjectBrief, ProjectInput } from '../core/projects.ts';
import { ProjectEditor } from './ProjectEditor.tsx';
import { ProjectFacts } from './ProjectFacts.tsx';
import { ProjectBriefs } from './ProjectBriefs.tsx';

export function ProjectsView({ goalId, projects, briefs, busy, onSave, practice, onRevise, onDiscuss }: { onDiscuss: (project: Project) => void; goalId: string; projects: Project[]; briefs: ProjectBrief[];
  onRevise: (input: BriefRevisionInput) => Promise<boolean>; practice: ProjectPracticeActions; busy: boolean; onSave: (input: ProjectInput) => Promise<boolean> }) {
  const [editing, setEditing] = useState<Project | 'new' | null>(null);
  const versions = projects.filter(item => item.goalId === goalId);
  const latest = versions.filter(item => !versions.some(other => other.id === item.id && other.version > item.version));
  if (editing) return <ProjectEditor goalId={goalId} project={editing === 'new' ? undefined : editing} busy={busy} onSave={onSave} onCancel={() => setEditing(null)} />;
  return <div className="stack"><section className="card stack">
    <div className="section-heading">
      <div>
        <h2>把一段经历讲清楚</h2>
        <p className="muted">从一次工作、实习、课程或校园活动开始，记录你负责什么、做过哪些选择，以及结果有什么依据。修订保留旧版本，模型表达草稿与事实分开。</p>
      </div>
      <button className="primary" disabled={busy} onClick={() => setEditing('new')}>添加项目</button>
    </div></section>
    {latest.map(project => <section className="card stack" key={project.id}>
      <div className="section-heading">
        <h2>{project.title} · v{project.version}</h2>
        <div className="button-row">
          <button disabled={busy} onClick={() => onDiscuss(project)}>与教练讨论此项目</button>
          <button disabled={busy} onClick={() => setEditing(project)}>修订项目事实</button>
        </div>
      </div>
      <ProjectFacts facts={project.facts} />
      <ProjectBriefs project={project} versions={versions} briefs={briefs} practice={practice} onRevise={onRevise} />
      {project.version > 1 && <details><summary>项目历史版本</summary>{versions.filter(item => item.id === project.id && item.version < project.version).map(item =>
        <section key={item.version}><h3>{item.title} · v{item.version} · {item.changeReason}</h3><ProjectFacts facts={item.facts} /></section>)}</details>}
    </section>)}
  </div>;
}
