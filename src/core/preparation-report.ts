import type { Snapshot } from './api.ts';
import type { DailyReview } from './daily-review.ts';
import type { Plan } from './models.ts';
import type { SavedAttempt } from './progress.ts';
import type { Interview } from './interviews.ts';

// Treat all stored prose as text, not Markdown or executable HTML.
function text(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replace(/[\\`*_{}\[\]()#+.!|~-]/g, '\\$&').replaceAll('\n', '\n> ');
}
const field = (name: string, value: string) => `\n${name}：${text(value || '未填写')}\n`;
const empty = '当前没有记录。\n';

function planReport(plan: Plan): string {
  return `### ${text(plan.title)}\n` + field('来源', `${plan.id} / 版本 ${plan.version} / 状态 ${plan.status}`)
    + field('当前任务合计', `${plan.tasks.length} 项任务，预计 ${plan.tasks.reduce((sum, task) => sum + task.minutes, 0)} 分钟`)
    + (plan.replan ? field('重排说明', '重排前后可能沿用标题与说明原文，投入和日期以当前任务为准，未覆盖范围需重新核对') : '')
    + field('未覆盖范围', plan.uncovered.join('；'))
    + plan.tasks.map(task => `\n#### ${text(task.title)}\n`
      + field('任务来源', `${plan.id} / ${task.id}`)
      + field('安排', `${task.startDate} 至 ${task.endDate}；状态 ${task.status}；预计 ${task.minutes} 分钟；任务实际累计 ${task.actualMinutes} 分钟`)
      + field('验收标准', task.acceptance) + field('安排依据', task.rationale)).join('')
    + plan.milestones.map(item => field('里程碑', `${item.title} / ${item.dueDate} / 任务 ${item.taskIds.join('、')}`)).join('');
}
function attemptReport(attempt: SavedAttempt): string {
  const assessment = attempt.assessment;
  const sources = { self: '用户自评', manual: '人工评估', model: '模型评估' };
  return `### 练习 ${text(attempt.id)}\n`
    + field('来源', `原计划 ${attempt.planId} / 任务 ${attempt.taskId} / ${attempt.createdAt}`)
    + field('作答条件（用户自报）', `使用提示：${attempt.hinted ? '是' : '否'}；变式：${attempt.variant ? '是' : '否'}`)
    + field('问题', attempt.question) + field('原始作答', attempt.answer)
    + (assessment ? field('最新评估', `${sources[assessment.source]} / ${assessment.level}`)
      + field('评估理由', assessment.rationale) + field('原答证据', assessment.evidence) : '\n尚未评估。\n');
}
function interviewReport(item: Interview): string {
  return `### ${text(item.title)}\n` + field('来源', `${item.id} / 版本 ${item.version} / ${item.date}`)
    + item.questions.map(question => field('问题', `${question.id} / ${question.question}`)
      + field('回忆的回答', question.answer) + field('记录的面试官反馈', question.feedback)
      + field('反馈来源（用户填写）', question.feedbackSource) + field('用户推测', question.inference)).join('');
}
export function preparationReport(snapshot: Pick<Snapshot,"goals"|"jobs"|"plans"|"attempts"|"interviews">, daily: DailyReview[], goalId: string): string {
  const goal = snapshot.goals.find(item => item.id === goalId);
  if (!goal) throw new Error('求职目标不存在');
  const plans = snapshot.plans.filter(item => item.goalId === goalId);
  const attempts = snapshot.attempts.filter(item => item.goalId === goalId);
  const interviews = snapshot.interviews.filter(item => item.goalId === goalId);
  const records = daily.filter(item => item.goalId === goalId);
  return '# 面试准备总结\n' + field('生成时间', new Date().toISOString())
    + field('目标描述', goal.description) + field('目标', goal.name) + field('来源', `${goal.id} / 版本 ${goal.version}`)
    + field('准备周期', `${goal.calendar?.startDate ?? '时间待定'} 至 ${goal.calendar?.endDate ?? '时间待定'} / ${goal.timezone}`)
    + '\n范围：本目标全部计划、原始练习及最新评估、每日记录全部修订、面试复盘。不是完整备份；不含材料原文、完整会话、模型配置和凭据。正文可能包含个人信息，文件未加密。\n'
    + '\n用户自报和模型评估不等于已验证的掌握程度；历史计划可能重复引用同一任务，不跨计划累加工时。每日总投入与任务累计耗时独立，不相加。\n'
    + '\n## 目标内岗位（含关联修订）\n' + (snapshot.jobs.filter(j => j.goalId === goalId).map(j => field('岗位', `${j.company} / ${j.title} / v${j.version} / JD ${j.jdMaterialId}`)).join('') || empty)
    + '\n## 计划与进度\n' + (plans.map(planReport).join('\n') || empty)
    + '\n## 练习与最新评估\n' + (attempts.map(attemptReport).join('\n') || empty)
    + '\n## 每日记录（用户自报，含历史修订）\n' + (records.map(item => field('记录来源', `${item.goalId} / ${item.date} / 修订 ${item.revision} / 计划 ${item.planId ?? '无'}`)
      + field('投入', `首次记录预计 ${item.plannedMinutes} 分钟 / 实际 ${item.actualMinutes} 分钟 / 有未完成：${item.hasUnfinished ? '是' : '否'}`)
      + field('原因与说明', item.reason)).join('\n') || empty)
    + '\n## 面试复盘（用户记录）\n' + (interviews.map(interviewReport).join('\n') || empty);
}
