import type { AssessmentRevision } from '../core/assessments.ts';
import { capabilityLabels } from './AssessmentEditor.tsx';

export function AssessmentHistory({ items, readOnly = false }: { items: AssessmentRevision[]; readOnly?: boolean }) {
  return <div>{[...items].reverse().map(item => <details key={item.revision} open={item.revision === items.at(-1)?.revision}>
    <summary>评估 v{item.revision} · {item.source === 'self' ? '自评' : item.source === 'manual' ? '人工反馈' : '模型评估'} · {capabilityLabels[item.level]}</summary>
    <p className="muted">{item.sourceDetail} · {new Date(item.createdAt).toLocaleString()} · {item.correctionReason}</p>
    {item.modelRun && <small className="muted">模型运行：{item.modelRun.runId}。模型判断可能有误。{!readOnly && '可展开下方修订入口纠正。'}</small>}
    <blockquote className="preserve">{item.evidence}</blockquote><p className="preserve">判断依据：{item.rationale}</p>
    <p className="preserve">{item.feedback}</p>{item.gaps.length > 0 && <ul>{item.gaps.map((gap, index) => <li key={index}>{gap}</li>)}</ul>}
    {item.nextReviewDate && <p>建议复测：{item.nextReviewDate}（排期以当前启用计划为准）</p>}
  </details>)}</div>;
}
