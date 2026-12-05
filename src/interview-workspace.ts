import {invoke} from "@tauri-apps/api/core";
import {goalPlans} from "./planning";
import {appendPractice} from "./review-workspace";
import {interviewFollowupSchema,type Interview,type InterviewFollowupInput} from "./core/interviews";
import type {Goal} from "./core/models";
export const interviewHistory=(goalId:string)=>invoke<Interview[]>("interview_history",{goalId});
export async function interviewDraft(goalId:string,raw:InterviewFollowupInput){
 const input=interviewFollowupSchema.parse(raw);
 const [prep,plans,rows]=await Promise.all([invoke<{goals:Goal[]}>("preparation"),goalPlans(goalId),interviewHistory(goalId)]);
 const goal=prep.goals.find(g=>g.id===goalId),source=plans.find(p=>p.status==="active"),interview=rows.find(i=>i.id===input.interviewId);
 if(!goal||!source||source.id!==input.planId||source.version!==input.expectedVersion)throw Error("请检查当前启用计划和版本");
 if(!interview||interview.version!==input.interviewVersion)throw Error("复盘版本已变化");
 const q=interview.questions.find(q=>q.id===input.questionId);if(!q)throw Error("面试问题不存在");
 const task={id:"interview:"+interview.id+":"+q.id,title:("面试补强："+q.question).slice(0,300),topicId:q.topicId,kind:"verification" as const,minutes:input.minutes,priority:1,dependencies:[],stage:"面试复盘",
   acceptance:("换一个场景独立回答并保存新作答："+q.question).slice(0,5000),rationale:"复盘 "+interview.id+" v"+interview.version+"。用户回忆："+q.answer.slice(0,1000)+"；面试官反馈："+(q.feedback.slice(0,1000)||"未记录")+"；反馈来源："+q.feedbackSource.slice(0,500)+"；个人推断："+q.inference.slice(0,1000)};
 return {...appendPractice(goal,source,task,input.earliestDate,"面试补强计划"),interviewSource:{id:interview.id,version:interview.version}};
}
