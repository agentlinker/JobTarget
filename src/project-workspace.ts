import {invoke} from "@tauri-apps/api/core";
import type {Goal,TaskInput} from "./core/models";
import type {Project,ProjectBrief} from "./core/projects";
import {projectPracticeSchema,type ProjectPracticeInput} from "./core/project-practice";
import {projectTrainingSteps} from "./core/project-training";
import {layeredAnswerPrefix,projectPracticeTaskId} from "./core/project-practice-source";
import {goalPlans} from "./planning";
import {appendPractices} from "./review-workspace";
export interface ProjectHistory{projects:Project[];projectBriefs:ProjectBrief[]}
export const projectHistory=(goalId:string)=>invoke<ProjectHistory>("project_history",{goalId});
export async function projectDraft(goalId:string,raw:ProjectPracticeInput){
 const input=projectPracticeSchema.parse(raw);
 const [data,plans,library]=await Promise.all([invoke<{goals:Goal[]}>("preparation"),goalPlans(goalId),projectHistory(goalId)]);
 const goal=data.goals.find(g=>g.id===goalId),source=plans.find(p=>p.status==="active"),brief=library.projectBriefs.find(b=>b.id===input.briefId);
 if(!goal||!source||source.id!==input.planId||source.version!==input.expectedVersion)throw Error("请重新选择启用计划");
 if(!brief||library.projects.find(p=>p.id===brief.projectId)?.version!==brief.projectVersion)throw Error("表达草稿所用事实已变化");
 return {...appendPractices(goal,source,practiceTasks(brief,input),input.earliestDate,"项目练习计划"),projectBriefId:brief.id};
}
function practiceTasks(brief: ProjectBrief, input: ProjectPracticeInput): TaskInput[] {
  if ('training' in input) {
    const steps = projectTrainingSteps(brief);
    return steps.map((step, index) => ({ id: step.id, title: `${step.stage}：${step.question}`.slice(0, 300), topicId: input.topicId,
      kind: 'verification', minutes: input.minutes, priority: 1, dependencies: index ? [steps[index - 1]!.id] : [], stage: step.stage,
      acceptance: `${layeredAnswerPrefix}${step.question}`,
      rationale: `项目 ${brief.projectId} 事实 v${brief.projectVersion}；表达草稿 ${brief.id}；引用事实：${step.factIds.join('、')}`.slice(0, 5000) }));
  }
  const followup = brief.followups[input.followupIndex];
  if (!followup) throw new Error('追问不存在');
  return [{ id: projectPracticeTaskId(brief.id, input.followupIndex), title: `项目追问：${followup.question}`.slice(0, 300), topicId: input.topicId,
    kind: 'verification', minutes: input.minutes, priority: 1, dependencies: [], stage: '项目练习',
    acceptance: `独立回答并保存新的练习记录；不补造未知指标。追问：${followup.question}`,
    rationale: `项目 ${brief.projectId} 事实 v${brief.projectVersion}；表达草稿 ${brief.id}；追问 ${input.followupIndex + 1}。引用事实：${followup.factIds.join('、')}`.slice(0, 5000) }];
}
