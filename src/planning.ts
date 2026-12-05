import {invoke} from "@tauri-apps/api/core";
import {z} from "zod";
import {planSchema,dateSchema} from "./core/schemas";
import {scheduleTasks} from "./core/schedule";
import {validateMilestones} from "./core/milestones";
import {replanTasks} from "./core/replan";
import {moveTaskBatch,taskMoveProposalSchema} from "./core/task-move-proposal";
import {taskDefinition,type Goal,type Plan,type PlanInput,type Task} from "./core/models";

export const planProposalSchema=z.object({
  expectedGoalVersion:z.number().int().positive(),source:z.object({id:z.string(),version:z.number().int().positive()}).nullable(),
  fromDate:dateSchema,plan:planSchema
}).strict();
export const goalPlans=(goalId:string)=>invoke<Plan[]>("goal_plans",{goalId});
export const planWrite=(action:string,input:object)=>{
  const operationId=crypto.randomUUID();
  return invoke<string>("save_preparation",{action,input:{...input,operationId},operationId});
};
export async function scheduleDraft(goal:Goal,input:PlanInput,source:Plan|undefined,fromDate:string){
  const plan=planSchema.parse(input);
  if(plan.goalId!==goal.id||!goal.calendar)throw Error("请检查目标与时间预算");
  if(fromDate<goal.calendar.startDate||fromDate>goal.calendar.endDate)throw Error("起始日期超出目标范围");
  let tasks:Task[];
  if(source){
    const evidence=await invoke<string[]>("plan_evidence_tasks",{goalId:goal.id,planId:source.id});
    tasks=replanTasks(source,plan,goal.calendar,fromDate,evidence);
  }else{
    const scheduled=new Map(scheduleTasks({...goal.calendar,startDate:fromDate},plan.tasks).map(t=>[t.id,t]));
    tasks=plan.tasks.map(t=>({...t,...scheduled.get(t.id)!,status:"pending",actualMinutes:0}));
  }
  validateMilestones(plan.milestones,tasks,goal.calendar);
  return {...plan,baseGoalVersion:goal.version,tasks,replan:source?{sourcePlanId:source.id,sourceVersion:source.version,fromDate}:null};
}
export async function coachDraft(currentGoal:string,raw:unknown){
  const input=planProposalSchema.parse(raw);
  if(input.plan.goalId!==currentGoal)throw Error("计划不属于当前对话");
  const [data,plans]=await Promise.all([invoke<{goals:Goal[]}>("preparation"),goalPlans(currentGoal)]);
  const goal=data.goals.find(g=>g.id===currentGoal),active=plans.find(p=>p.status==="active");
  if(!goal||goal.version!==input.expectedGoalVersion||input.source?.id!==active?.id||input.source?.version!==active?.version)throw Error("准备依据已变化，请重新读取");
  return scheduleDraft(goal,input.plan,active,input.fromDate);
}
export function moveDraft(goal:Goal,plan:Plan,taskId:string,startDate:string,endDate:string){
  if(!goal.calendar)throw Error("缺少时间预算");
  return movedDraft(goal,plan,{sourcePlanId:plan.id,expectedVersion:plan.version,title:("调整排期 · "+plan.title).slice(0,200),moves:[{taskId,startDate,endDate}]});
}
function movedDraft(goal:Goal,plan:Plan,input:z.infer<typeof taskMoveProposalSchema>){
  if(!goal.calendar||plan.id!==input.sourcePlanId||plan.version!==input.expectedVersion||plan.status!=="active")throw Error("请重新读取启用计划和预算");
  const tasks=moveTaskBatch(goal.calendar,plan.tasks,input.moves);
  validateMilestones(plan.milestones,tasks,goal.calendar);
  return {goalId:goal.id,title:input.title,uncovered:plan.uncovered,milestones:plan.milestones,baseGoalVersion:goal.version,tasks,
    replan:{sourcePlanId:plan.id,sourceVersion:plan.version,fromDate:input.moves.map(m=>m.startDate).sort()[0]}};
}
export async function batchMoveDraft(goalId:string,raw:unknown){
  const input=taskMoveProposalSchema.parse(raw);
  const [data,plans]=await Promise.all([invoke<{goals:Goal[]}>("preparation"),goalPlans(goalId)]);
  const goal=data.goals.find(g=>g.id===goalId),plan=plans.find(p=>p.status==="active");
  if(!goal||!plan)throw Error("请先选择有启用计划的目标");
  return movedDraft(goal,plan,input);
}


import {diagnosticPlanSchema,type Diagnostic,type DiagnosticPlanInput} from "./core/diagnostics";
import {diagnosticTaskId} from "./core/diagnostic-source";
export async function diagnosticDraft(input:DiagnosticPlanInput){
  const request=diagnosticPlanSchema.parse(input);
  const [prep,plans,history]=await Promise.all([invoke<{goals:Goal[]}>("preparation"),goalPlans(request.goalId),invoke<{diagnostics:Diagnostic[]}>("diagnosis_history",{goalId:request.goalId})]);
  const goal=prep.goals.find(g=>g.id===request.goalId),d=history.diagnostics[0],source=plans.find(p=>p.status==="active");
  if(!goal?.calendar||!d||d.version!==request.diagnosticVersion)throw Error("请检查时间预算及诊断版本");
  if(source?.id!==request.plan?.id||source?.version!==request.plan?.version)throw Error("当前计划已变化");
  if(request.earliestDate<goal.calendar.startDate||request.earliestDate>goal.calendar.endDate)throw Error("起始日期超出预算范围");
  const additions=request.itemIds.map(id=>{
    const item=d.items.find(i=>i.id===id);if(!item)throw Error("诊断主题不存在");
    return {id:diagnosticTaskId(d,id),topicId:item.topicId,title:("诊断 · "+item.requirement).slice(0,300),kind:"verification" as const,minutes:request.minutesPerItem,priority:1,dependencies:[],stage:"初始诊断",acceptance:"独立回答并保存原答："+item.question,rationale:item.source?.quote??item.sourceNote};
  });
  if(source?.tasks.some(t=>additions.some(a=>a.id===t.id)))throw Error("该诊断主题已加入当前计划");
  const fixed=source?.tasks.filter(t=>!["skipped","cancelled"].includes(t.status))??[];
  const scheduled=new Map(scheduleTasks({...goal.calendar,startDate:request.earliestDate},additions,fixed).map(t=>[t.id,t]));
  const tasks=[...(source?.tasks??[]),...additions.map(t=>({...t,...scheduled.get(t.id)!,actualMinutes:0,status:"pending" as const}))];
  const plan=planSchema.parse({goalId:goal.id,title:source?("诊断补充 · "+source.title).slice(0,200):"初始诊断 · 验证岗位差距",tasks:tasks.map(taskDefinition),milestones:source?.milestones??[],uncovered:source?.uncovered??[]});
  return {...plan,tasks,diagnosticVersion:d.version,baseGoalVersion:goal.version,replan:source?{sourcePlanId:source.id,sourceVersion:source.version,fromDate:request.earliestDate}:null};
}

import {taskStatusSchema,transitionTask,type TaskStatusChange} from "./core/task-status";
import {moveScheduledTask} from "./core/reschedule";
import type {ChangeReference,ProgressAction} from "./core/progress-actions";
export const changesFor=(goalId:string)=>invoke<ChangeReference[]>("plan_changes",{goalId});
export function taskChange(goal:Goal,plan:Plan,id:string,change:TaskStatusChange){
 if(!goal.calendar)throw Error("缺少时间预算");
 const input=taskStatusSchema.parse({...change,planId:plan.id,taskId:id,expectedVersion:plan.version});
 const updated=transitionTask(goal.calendar,plan.tasks,input);
 validateMilestones(plan.milestones,plan.tasks.map(t=>t.id===id?updated:t),goal.calendar);
 return {goalId:goal.id,planId:plan.id,expectedVersion:plan.version,taskId:id,updated};
}
export async function progressInput(goalId:string,plan:Plan,action:ProgressAction){
 if(action.type==="complete")return {command:"completeTask",input:{...action,goalId}};
 if(action.type==="undo")return {command:"undoChange",input:{...action,goalId}};
 const data=await invoke<{goals:Goal[]}>("preparation"),goal=data.goals.find(g=>g.id===goalId);
 if(!goal?.calendar)throw Error("缺少目标预算");
 const updated=moveScheduledTask(goal.calendar,plan.tasks,action);
 validateMilestones(plan.milestones,plan.tasks.map(t=>t.id===updated.id?updated:t),goal.calendar);
 return {command:"changeTask",input:{...action,goalId,updated}};
}

import {resolveProgressAction} from "./core/progress-actions";
export async function chatProgress(goalId:string,message:string){
  const [plans,changes]=await Promise.all([goalPlans(goalId),changesFor(goalId)]);
  const active=plans.find(p=>p.status==="active")??null;
  const action=resolveProgressAction(message,active,changes);
  return action&&active?progressInput(goalId,active,action):null;
}
