import { projectPracticeSource } from '../core/project-practice-source.ts';
import type { Task } from '../core/models.ts';
import type { Snapshot } from '../core/api.ts';
export function ProjectPracticeSource({ task, data, onUseQuestion }: { task: Task; data: Pick<Snapshot,'projects'|'projectBriefs'>; onUseQuestion: (question: string) => void }) {
  const source = projectPracticeSource(task, data.projectBriefs);
  if (!source) return null;
  const project = data.projects.find(item => item.id === source.brief.projectId && item.version === source.brief.projectVersion);
  const latest = Math.max(...data.projects.filter(item => item.id === source.brief.projectId).map(item => item.version));
  return <section className="notice"><strong>项目练习来源：{project?.title} · 事实 v{source.brief.projectVersion}</strong>
    {latest !== source.brief.projectVersion && <p>项目事实已更新，请先核对当前事实；本任务保留当时的追问来源。</p>}
    <p>{'stage' in source ? `分层训练 · ${source.stage}` : source.brief.manualRevision ? `人工修订稿：${source.brief.manualRevision.reason}` : '模型生成的追问'}</p>
    <p>{source.followup.question}</p><button type="button" onClick={() => onUseQuestion(source.followup.question)}>{'stage' in source ? '使用本层问题作答' : '使用这条追问作答'}</button>
    <details><summary>查看引用事实（作答时查看请勾选使用提示）</summary>{source.followup.factIds.map(id => {
      const fact = project?.facts.find(item => item.id === id);
      return <p key={id}>{fact?.statement} · {fact?.status === 'unknown' ? '待核实' : '用户记录'} · 来源：{fact?.source}</p>;
    })}</details>
  </section>;
}
