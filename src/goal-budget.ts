import { invoke } from "@tauri-apps/api/core";
import { goalUpdateSchema,sameCalendar,type GoalUpdateInput,type GoalUpdatePreview } from "./core/goal-updates";
import {goalPlans} from "./planning";
import {replanTasks} from "./core/replan";
import {validateCalendar} from "./core/calendar";
import {taskDefinition,type Goal} from "./core/models";

export async function budgetPreview(raw:GoalUpdateInput):Promise<GoalUpdatePreview>{
  const input=goalUpdateSchema.parse(raw);
  const [data,plans]=await Promise.all([invoke<{goals:Goal[]}>("preparation"),goalPlans(input.id)]);
  const before=data.goals.find(g=>g.id===input.id),sourcePlan=plans.find(p=>p.status==="active")??null;
  if(!before||before.version!==input.expectedVersion||sourcePlan?.id!==input.expectedPlan?.id||sourcePlan?.version!==input.expectedPlan?.version)throw Error("目标或启用计划已变化，请重新预览");
  new Intl.DateTimeFormat("zh-CN",{timeZone:input.goal.timezone});
  const calendar=input.goal.calendar;
  if(sourcePlan&&!calendar)throw Error("启用计划存在时不能清空时间预算");
  if(calendar)validateCalendar(calendar);
  if(!sourcePlan||sameCalendar(before.calendar,calendar))return {before,sourcePlan,tasks:sourcePlan?.tasks??null,replanned:false};
  const evidence=await invoke<string[]>("plan_evidence_tasks",{goalId:input.id,planId:sourcePlan.id});
  const tasks=replanTasks(sourcePlan,{...sourcePlan,tasks:sourcePlan.tasks.map(taskDefinition)},calendar!,input.fromDate,evidence);
  return {before,sourcePlan,tasks,replanned:true};
}

export function budgetChange(input:GoalUpdateInput,preview:GoalUpdatePreview){
 const source=preview.sourcePlan;
 return {...input.goal,id:input.id,expectedVersion:input.expectedVersion,expectedPlan:input.expectedPlan,
   scheduled:preview.replanned&&source?{goalId:input.id,baseGoalVersion:input.expectedVersion+1,title:source.title,uncovered:source.uncovered,milestones:source.milestones,tasks:preview.tasks,replan:{sourcePlanId:source.id,sourceVersion:source.version,fromDate:input.fromDate}}:null};
}
