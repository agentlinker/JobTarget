import {invoke} from "@tauri-apps/api/core";
import {TaskPractice} from "./ui/TaskPractice";
import {StudyGuideEvidence} from "./ui/StudyGuideView";
import {projectHistory,type ProjectHistory} from "./project-workspace";
import type {Diagnostic} from "./core/diagnostics";
import {studyGuideRevisionSchema,type StudyGuide} from "./core/study-guides";
import {attemptSchema} from "./core/schemas";
import {useEffect,useState} from "react";
import {goalPlans,planWrite} from "./planning";
import {practiceRecords,reviewDraft,type PracticeRecord} from "./review-workspace";
import {assessmentSchema} from "./core/assessments";
import {correctionSchema} from "./core/corrections";
import {attemptBelongsToPlan} from "./core/progress";
import type {Goal,Plan} from "./core/models";
import type {Material} from "./core/materials";
import {AssessmentEditor,capabilityLabels} from "./ui/AssessmentEditor";
import {AssessmentHistory} from "./ui/AssessmentHistory";
import {CorrectionEditor} from "./ui/CorrectionEditor";
import {ReviewComposer} from "./ui/ReviewComposer";

export function PracticeRecords({goal,materials,changed,openPlan}:{goal?:Goal;materials:Material[];changed:()=>void;openPlan:()=>void}){
 const [rows,setRows]=useState<PracticeRecord[]>([]),[error,setError]=useState(""),[busy,setBusy]=useState(false),[rev,refresh]=useState(0),[active,setActive]=useState<Plan>();
 const [projects,setProjects]=useState<ProjectHistory>({projects:[],projectBriefs:[]}),[guides,setGuides]=useState<StudyGuide[]>([]),[diagnostics,setDiagnostics]=useState<Diagnostic[]>([]);
 useEffect(()=>{let live=true;if(goal)void Promise.all([practiceRecords(goal.id),goalPlans(goal.id),projectHistory(goal.id),invoke<StudyGuide[]>("guide_history",{goalId:goal.id}),invoke<{diagnostics:Diagnostic[]}>("diagnosis_history",{goalId:goal.id})])
  .then(([attempts,plans,projects,guides,diagnostics])=>{if(live){setRows(attempts);setProjects(projects);setGuides(guides);setDiagnostics(diagnostics.diagnostics);setActive(plans.find(p=>p.status==="active"))}},e=>{if(live)setError(String(e))});return()=>{live=false}},[goal?.id,goal?.version,rev]);
 const run=async(fn:()=>Promise<unknown>)=>{setBusy(true);setError("");try{await fn();refresh(r=>r+1);changed();return true}catch(e){setError(String(e));return false}finally{setBusy(false)}};
 const today=goal&&new Intl.DateTimeFormat("sv-SE",{timeZone:goal.timezone,year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
 return <section className="stack">
   <header className="page-header">
     <div>
       <div className="eyebrow">实战闭环</div>
       <h2>练习记录</h2>
       <p className="muted">阅读任务导学、独立作答、核对原答评估，并通过纠错工作单安排变式复测。</p>
     </div>
     {rows.length>0&&<span className="badge badge-accent">共 {rows.length} 条作答</span>}
   </header>
   {error&&<p role="alert">{error}</p>}
   {goal&&active&&<section className="card stack"><TaskPractice key={active.id} plan={active} busy={busy} data={{...projects,diagnostics,studyGuides:guides,materials,attempts:rows,corrections:rows.flatMap(r=>r.corrections)}}
     onReviseGuide={v=>run(()=>planWrite("reviseStudyGuide",{goalId:goal.id,...studyGuideRevisionSchema.parse(v)}))} onSave={v=>run(()=>planWrite("recordAttempt",{goalId:goal.id,...attemptSchema.parse(v)}))}/></section>}
   {!rows.length&&<section className="card stack">
     <h3>{goal?"还没有保存的作答":"请先选择准备目标"}</h3>
     <p className="muted">{goal?"可以在上方按计划任务独立作答，或直接在教练对话中请教练结合岗位出一道题。":"在左上角选择求职目标后，即可查看与记录该目标下的全部练习与评估。"}</p>
   </section>}
   {goal&&rows.map(row=>{
     const attempt={...row,assessmentHistory:[...row.assessments].reverse()},latest=row.assessments[0],cal=goal.calendar;
     return <article className="card attempt-card stack" key={row.id}>
       <div className="section-heading">
         <div>
           <h3>{row.question}</h3>
           <small className="muted">{row.topicId} · {new Date(row.createdAt).toLocaleDateString()} · {row.hinted?"使用提示":"独立作答"}{row.variant?" · 变式问题":""}</small>
         </div>
         <span className={latest?(latest.level==="needs_prompt"?"badge badge-warn":"badge badge-success"):"badge"}>
           {latest?capabilityLabels[latest.level]:"待评估"}
         </span>
       </div>
       <div className="attempt"><p className="preserve">{row.answer}</p></div>
       <StudyGuideEvidence guide={guides.find(g=>g.id===row.guideId)}/>
       <AssessmentHistory items={attempt.assessmentHistory}/>
       <AssessmentEditor key={"a"+(latest?.revision??0)} attempt={attempt} busy={busy} onSave={v=>run(()=>planWrite("saveAssessment",{goalId:goal.id,...assessmentSchema.parse(v)}))}/>
       <CorrectionEditor key={"c"+(latest?.revision??0)+":"+(row.corrections[0]?.revision??0)} attempt={attempt} history={row.corrections} materials={materials} busy={busy} onSave={v=>run(()=>planWrite("saveCorrection",{goalId:goal.id,...correctionSchema.parse(v)}))}/>
       {cal&&active&&latest&&attemptBelongsToPlan(attempt,active.id)&&<ReviewComposer key={"r"+latest.revision+":"+active.version} plan={active} attempt={attempt} earliest={today!>cal.startDate?today!:cal.startDate} end={cal.endDate} busy={busy} onSave={v=>run(async()=>{await planWrite("savePlanDraft",await reviewDraft(goal.id,v));openPlan()})}/>}
     </article>;
   })}
 </section>;
}
