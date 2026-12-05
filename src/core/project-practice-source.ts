import type { Task } from './models.ts';
import { projectTrainingSteps } from './project-training.ts';
import type { ProjectBrief } from './projects.ts';
export function projectPracticeTaskId(briefId: string, index: number): string { return `project-practice:${briefId}:${index}`; }
export const layeredAnswerPrefix = '保存本人作答；记录提示使用情况；不补造指标。';
export function projectPracticeSource(task: Pick<Task, 'id' | 'stage' | 'acceptance'>, briefs: ProjectBrief[]) {
  for (const brief of briefs) {
    const step = projectTrainingSteps(brief).find(item => item.id === task.id);
    if (step) {
      const question = task.acceptance.startsWith(layeredAnswerPrefix)
        ? task.acceptance.slice(layeredAnswerPrefix.length) : task.acceptance;
      const factIds = task.stage === '技术深挖'
        ? [...new Set(brief.sections.flatMap(section => section.factIds))] : step.factIds;
      return { brief, followup: { question, factIds }, stage: task.stage };
    }
    const index = brief.followups.findIndex((_, index) => projectPracticeTaskId(brief.id, index) === task.id);
    if (index >= 0) return { brief, followup: brief.followups[index]! };
  }
  return null;
}
