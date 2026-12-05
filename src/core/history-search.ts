import type { Job } from './jobs.ts';
import type { Snapshot } from './api.ts';
import type { Goal, Plan } from './models.ts';
import type { SavedAttempt } from './progress.ts';
import type { Interview } from './interviews.ts';

type RecordValue = { kind: 'job'; record: Job } | { kind: 'goal'; record: Goal } | { kind: 'plan'; record: Plan }
  | { kind: 'attempt'; record: SavedAttempt } | { kind: 'interview'; record: Interview };
export type HistoryItem = RecordValue & { key: string; id: string; goalId: string; title: string; summary: string };
export type HistoryKind = HistoryItem['kind'];
export interface HistoryQuery { query: string; goalId: string; kind: HistoryKind | 'all' }

export type HistoryData = Pick<Snapshot,"goals"|"jobs"|"plans"|"attempts"|"interviews"|"studyGuides"|"corrections"|"materials">;
function historyItems(data: HistoryData): HistoryItem[] {
  return [
    ...data.jobs.map(record => ({ kind: 'job' as const, record, key: `job:${record.id}:${record.version}`, id: record.id, goalId: record.goalId,
      title: `${record.company} · ${record.title}`, summary: `岗位 v${record.version} · ${record.createdAt}` })),
    ...data.goals.map(record => ({ kind: 'goal' as const, record, key: `goal:${record.id}`, id: record.id, goalId: record.id,
      title: record.name, summary: `当前版本 v${record.version} · ${record.calendar?.startDate ?? '时间待定'} 至 ${record.calendar?.endDate ?? '时间待定'}` })),
    ...data.plans.map(record => ({ kind: 'plan' as const, record, key: `plan:${record.id}`, id: record.id, goalId: record.goalId,
      title: record.title, summary: `v${record.version} · ${record.status} · ${record.tasks.length} 项任务` })),
    ...data.attempts.map(record => ({ kind: 'attempt' as const, record, key: `attempt:${record.id}`, id: record.id, goalId: record.goalId,
      title: record.question, summary: `${record.createdAt} · 任务 ${record.taskId}` })),
    ...data.interviews.map(record => ({ kind: 'interview' as const, record, key: `interview:${record.id}:${record.version}`, id: record.id,
      goalId: record.goalId, title: record.title, summary: `${record.date} · v${record.version} · ${record.changeReason}` })),
  ];
}
function searchable(item: HistoryItem): string {
  // Only human-readable business fields are searchable; no serialized database or credentials.
  switch (item.kind) {
    case 'job': return `${item.record.company} ${item.record.jdMaterialId}`;
    case 'goal': return `${item.record.description} ${item.record.timezone}`;
    case 'plan': return [item.record.uncovered.join(' '), ...item.record.tasks.map(task =>
      [task.id, task.title, task.topicId, task.acceptance, task.rationale, task.stage].join(' ')),
      ...item.record.milestones.map(milestone => `${milestone.title} ${milestone.dueDate}`)].join(' ');
    case 'attempt': return [item.record.answer, item.record.topicId, item.record.planId,
      ...(item.record.assessmentHistory ?? []).map(entry => [entry.feedback, entry.rationale, entry.evidence, entry.gaps.join(' ')].join(' '))].join(' ');
    case 'interview': return item.record.questions.map(question => [question.question, question.answer,
      question.topicId, question.feedback, question.feedbackSource, question.inference].join(' ')).join(' ');
  }
}
export function searchHistory(data: HistoryData, input: HistoryQuery): HistoryItem[] {
  const query = input.query.trim().toLocaleLowerCase();
  return historyItems(data).filter(item => (!input.goalId || item.goalId === input.goalId)
    && (input.kind === 'all' || item.kind === input.kind)
    && (!query || `${item.id} ${item.title} ${item.summary} ${searchable(item)}`.toLocaleLowerCase().includes(query)));
}
