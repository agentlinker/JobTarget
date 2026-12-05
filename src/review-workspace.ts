import {invoke} from "@tauri-apps/api/core";
import {goalPlans,planWrite,scheduleDraft} from "./planning";
import {dailyReviewSchema,type DailyReview,type DailyReviewInput} from "./core/daily-review";
import type {Goal,Plan,ReplanInput,TaskInput} from "./core/models";
import {taskDefinition} from "./core/models";
import {reviewSchema,reviewTaskPrefix,type ReviewInput} from "./core/reviews";
import {scheduleTasks} from "./core/schedule";
import {planSchema} from "./core/schemas";
import {attemptBelongsToPlan,type SavedAttempt} from "./core/progress";
import type {AssessmentRevision} from "./core/assessments";
import type {Correction} from "./core/corrections";
import {correctionTaskId} from "./core/correction-source";

export interface DailyWorkbench{
 goal:Goal;active?:Plan;today:string;busy:boolean;
 save:(record:DailyReviewInput)=>Promise<void>;
 adjust:(input:ReplanInput)=>Promise<void>;
}
export const savedDays=(goalId:string)=>invoke<DailyReview[]>("daily_reviews",{goalId});
export const writeDay=(input:DailyReviewInput)=>planWrite("saveDailyReview",dailyReviewSchema.parse(input));
export async function dailyDraft(goal:Goal,source:Plan,input:ReplanInput){
 if(input.expectedVersion!==source.version||input.sourcePlanId!==source.id)throw Error("启用计划已变化，请重新预览");
 return planWrite("savePlanDraft",await scheduleDraft(goal,input.plan,source,input.fromDate));
}

export interface PracticeRecord extends SavedAttempt{assessments:AssessmentRevision[];corrections:Correction[]}
export const practiceRecords=(goalId:string)=>invoke<PracticeRecord[]>("practice_records",{goalId});
export async function reviewDraft(goalId:string,raw:ReviewInput){
 const input=reviewSchema.parse(raw);
 const [data,plans,records]=await Promise.all([invoke<{goals:Goal[]}>("preparation"),goalPlans(goalId),practiceRecords(goalId)]);
 const goal=data.goals.find(g=>g.id===goalId),source=plans.find(p=>p.status==="active");
 if(!goal?.calendar||!source||source.id!==input.planId||source.version!==input.expectedVersion)throw Error("请重新选择当前目标的启用计划");
 if(input.earliestDate<goal.calendar.startDate||input.earliestDate>goal.calendar.endDate)throw Error("复测日期超出目标范围");
 const attempt=records.find(r=>r.id===input.attemptId&&attemptBelongsToPlan(r,source.id));
 const assessment=attempt?.assessments[0],correction=attempt?.corrections[0];
 if(!attempt||!assessment||assessment.revision!==input.assessmentRevision)throw Error("作答或评估版本与当前计划不匹配");
 if(correction&&correction.assessmentRevision!==assessment.revision)throw Error("请先按最新评估修订纠错工作单");
 const prefix=reviewTaskPrefix(attempt.id),id=correction?correctionTaskId(correction):prefix+assessment.revision;
 if(source.tasks.some(t=>t.id===id||t.id.startsWith(prefix)&&["pending","in_progress"].includes(t.status)))throw Error("当前计划已安排这次作答的复测");
 const original=source.tasks.find(t=>t.id===attempt.taskId);
 if(!original)throw Error("原始任务不存在");
 const focus=assessment.gaps.join("；")||assessment.feedback;
 const task:TaskInput={id,title:("复测："+original.title).slice(0,300),topicId:attempt.topicId,kind:"verification",minutes:input.minutes,priority:1,dependencies:[],stage:"复测",
   acceptance:("独立回答变式问题并保存新作答。"+(correction?correction.nextQuestion+"；条件变化："+correction.changedConditions+"；":"")+focus).slice(0,5000),
   rationale:("作答 "+attempt.id+" · 评估 v"+assessment.revision+"（"+assessment.sourceDetail+"）。"+assessment.rationale.slice(0,1000)+"；原答："+assessment.evidence.slice(0,1000)+"；反馈："+assessment.feedback.slice(0,1000)).slice(0,5000)};
 return {...appendPractice(goal,source,task,input.earliestDate,"复测安排计划"),reviewSource:{id:attempt.id,revision:assessment.revision,correction:correction?.revision??0}};
}
export function appendPractice(goal:Goal,source:Plan,task:TaskInput,earliest:string,title:string){
 return appendPractices(goal,source,[task],earliest,title);
}
export function appendPractices(goal:Goal,source:Plan,additions:TaskInput[],earliest:string,title:string){
 if(!goal.calendar||earliest<goal.calendar.startDate||earliest>goal.calendar.endDate)throw Error("补练日期超出目标范围");
 if(source.tasks.some(t=>additions.some(a=>a.id===t.id)))throw Error("当前计划已经有这项补练");
 const fixed=source.tasks.filter(t=>!["skipped","cancelled"].includes(t.status));
 const scheduled=new Map(scheduleTasks({...goal.calendar,startDate:earliest},additions,fixed).map(t=>[t.id,t]));
 const plan=planSchema.parse({goalId:goal.id,title,tasks:[...source.tasks.map(taskDefinition),...additions],milestones:source.milestones,uncovered:source.uncovered});
 return {...plan,tasks:[...source.tasks,...additions.map(task=>({...task,...scheduled.get(task.id)!,status:"pending" as const,actualMinutes:0}))],baseGoalVersion:goal.version,replan:{sourcePlanId:source.id,sourceVersion:source.version,fromDate:earliest}};
}
