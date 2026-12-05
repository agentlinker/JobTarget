import type { HistoryItem } from '../core/history-search.ts';
import type { HistoryData } from '../core/history-search.ts';
import { AssessmentHistory } from './AssessmentHistory.tsx';
import { InterviewQuestions } from './InterviewsView.tsx';
import { StudyGuideEvidence } from './StudyGuideView.tsx';
import { CorrectionHistory } from './CorrectionEditor.tsx';

export function HistoryRecord({ item, data }: { item: HistoryItem; data: HistoryData }) {
  if (item.kind === 'job') return <><p>公司：{item.record.company || '待补充'}</p><p>岗位：{item.record.title}</p><p>JD 材料标识：{item.record.jdMaterialId}</p><p>此处保留关联修订；材料按最新版本用于后续准备，原始引用仍按其版本回看。</p></>;
  if (item.kind === 'goal') {
    const goal = item.record;
    return <><p className="preserve">目标描述：{goal.description}</p><p>时区：{goal.timezone}</p>
      <p>周期：{goal.calendar?.startDate} 至 {goal.calendar?.endDate}</p>
      <p>每周可用分钟（周日至周六）：{goal.calendar?.weeklyMinutes.join('、')}</p>
      {Object.entries(goal.calendar?.exceptions ?? {}).map(([date, minutes]) => <p key={date}>{date}：{minutes} 分钟</p>)}</>;
  }
  if (item.kind === 'plan') {
    const plan = item.record;
    return <><p>未覆盖范围：{plan.uncovered.join('；') || '无'}</p>
      {plan.tasks.map(task => <article className="attempt" key={task.id}><h3>{task.title}</h3>
        <p>任务：{task.id} · 主题：{task.topicId} · {task.status} · {task.startDate} 至 {task.endDate}</p>
        <p>预计 {task.minutes} 分钟 · 实际累计 {task.actualMinutes} 分钟</p>
        <p className="preserve">验收：{task.acceptance}</p><p className="preserve">依据：{task.rationale}</p>
        <p>依赖：{task.dependencies.join('、') || '无'} · 阶段：{task.stage}</p></article>)}
      {plan.milestones.map(milestone => <p key={milestone.id}>里程碑：{milestone.title} · {milestone.dueDate} · {milestone.taskIds.join('、')}</p>)}</>;
  }
  if (item.kind === 'interview') return <InterviewQuestions interview={item.record} />;
  const attempt = item.record;
  return <><p>原计划：{attempt.planId ?? '目标独立练习'} · 任务：{attempt.taskId ?? '未关联'} · 主题：{attempt.topicId}</p>
    <p>{attempt.hinted ? '自报使用提示' : '自报独立作答'} · {attempt.variant ? '自报变式问题' : '普通练习'}</p>
    <h3>原始作答</h3><p className="preserve">{attempt.answer}</p>
    <StudyGuideEvidence guide={data.studyGuides.find(guide => guide.id === attempt.guideId)} />
    <AssessmentHistory items={attempt.assessmentHistory ?? []} readOnly />
    <CorrectionHistory history={data.corrections.filter(correction => correction.attemptId === attempt.id)}
      materials={data.materials.filter(material => material.goalId === item.goalId)} /></>;
}
