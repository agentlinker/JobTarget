import { useState } from 'react';
import { BriefEditor } from './BriefEditor.tsx';
import type { BriefRevisionInput } from '../core/projects.ts';
import { ProjectPracticeComposer } from './ProjectPracticeComposer.tsx';
import type { ProjectPracticeActions } from './ProjectPracticeComposer.tsx';
import type { Project, ProjectBrief } from '../core/projects.ts';

export function ProjectBriefs({ project, versions, briefs, practice, onRevise }: { project: Project; versions: Project[]; briefs: ProjectBrief[]; practice: ProjectPracticeActions; onRevise: (input: BriefRevisionInput) => Promise<boolean> }) {
  const [editing, setEditing] = useState<ProjectBrief | null>(null);
  if (editing) return <BriefEditor brief={editing} project={project} busy={practice.busy} onSave={onRevise} onCancel={() => setEditing(null)} />;
  return <section><h3>表达草稿与追问</h3><p className="muted">在准备教练中要求“根据项目事实生成表达提纲与连续追问，并保存草稿”。草稿不改变事实，请逐段检查归因和指标。</p>
    {briefs.filter(item => item.projectId === project.id).map(brief => {
      const source = versions.find(item => item.id === project.id && item.version === brief.projectVersion)!;
      const refs = (ids: string[]) => ids.map(id => source.facts.find(fact => fact.id === id)?.statement ?? '事实缺失').join('；');
      return <details key={brief.id}><summary>表达草稿 · 事实 v{brief.projectVersion}{brief.projectVersion !== project.version ? '（旧版本，请重新生成）' : ''}{brief.manualRevision ? ' · 人工修订' : ''}</summary>
        <p className="muted">{brief.manualRevision ? `人工修订 · ${brief.manualRevision.reason} · 原始生成模型` : '模型生成 · 模型配置'} {brief.modelRun.modelId} · {new Date(brief.createdAt).toLocaleString()} · 内容仍需核对</p>
        {brief.manualRevision && <details><summary>修订前内容</summary>{briefs.find(item => item.id === brief.manualRevision!.sourceBriefId)?.sections.map((item, index) => <p className="preserve" key={index}>{item.heading}：{item.text}</p>)}
          {briefs.find(item => item.id === brief.manualRevision!.sourceBriefId)?.followups.map((item, index) => <p key={index}>追问：{item.question}</p>)}</details>}
        {brief.projectVersion === project.version && <button disabled={practice.busy} onClick={() => setEditing(brief)}>修订表达草稿</button>}
        {brief.sections.map((section, index) => <article key={index}><h3>{section.heading}</h3><p className="preserve">{section.text}</p><small className="muted">对应事实：{refs(section.factIds)}</small></article>)}
        {brief.projectVersion === project.version && <section><h3>分层表达训练</h3><ProjectPracticeComposer brief={brief} actions={practice} /></section>}
        <h3>连续追问</h3>{brief.followups.map((followup, index) => <section key={index}><p>{index + 1}. {followup.question}<br /><small className="muted">相关事实或缺口：{refs(followup.factIds)}</small></p>
          {brief.projectVersion === project.version && <ProjectPracticeComposer brief={brief} index={index} actions={practice} />}</section>)}
      </details>;
    })}
  </section>;
}
