import {ProjectPanel} from "./ProjectPanel";
import {Resumes,exportVersion} from "./Resumes";
import {budgetPreview,budgetChange} from "./goal-budget";
import {GoalChanges} from "./ui/GoalChanges";
import {goalPlans} from "./planning";
import type {GoalUpdateInput,GoalUpdatePreview} from "./core/goal-updates";
import {useEffect,useState} from "react";
import {invoke} from "@tauri-apps/api/core";
import {GoalForm} from "./ui/GoalForm";
import {JobEditor} from "./ui/JobEditor";
import {MaterialEditor,materialLabels} from "./ui/MaterialEditor";
import type {Goal} from "./core/models";
import type {Job} from "./core/jobs";
import type {Material} from "./core/materials";
import {jobSchema} from "./core/jobs";
import {goalSchema,materialSchema} from "./core/schemas";
import {validateCalendar} from "./core/calendar";

interface Data{goals:Goal[];jobs:Job[];materials:Material[]}
type Editor={kind:"goal";goal?:Goal}|{kind:"job";job?:Job}|{kind:"material";material?:Material};
type ResumeTab="all"|"materials"|"tailored"|"projects";

const weekNames=["周日","周一","周二","周三","周四","周五","周六"];

export function Preparation({newGoalRequested,clearNewGoalRequest,onBusy,initialGoal,section,discuss,openPlan,changed,onSelect}:{newGoalRequested:boolean;clearNewGoalRequest:()=>void;section:"goals"|"jobs"|"resumes";onSelect:(id:string)=>void;changed:()=>void;discuss:(goal:string,id:string)=>Promise<void>;openPlan:(goal:string)=>void;onBusy:(v:boolean)=>void;initialGoal:string|null}){
 const [data,setData]=useState<Data>({goals:[],jobs:[],materials:[]}),[editor,setEditor]=useState<Editor|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[proposed,setProposed]=useState<{input:GoalUpdateInput;preview:GoalUpdatePreview}|null>(null);
 const [fromDate,setFromDate]=useState("");
 const [generating,setGenerating]=useState(false);
 const [resumeTab,setResumeTab]=useState<ResumeTab>("all");
 const refresh=async()=>setData(await invoke<Data>("preparation"));
 useEffect(()=>{void refresh().catch(e=>setError(String(e)))},[]);
 useEffect(()=>{
   if(newGoalRequested&&section==="goals"){
     setError("");setProposed(null);setEditor({kind:"goal"});clearNewGoalRequest();
   }
 },[newGoalRequested,section,clearNewGoalRequest]);
 const goal=data.goals.find(g=>g.id===initialGoal);
 async function save(action:string,parse:()=>unknown){
  setBusy(true);setError("");try{
   const id=await invoke<string>("save_preparation",{action,input:parse(),operationId:crypto.randomUUID()});
   await refresh();changed();if(action==="createGoal")onSelect(id);setProposed(null);setEditor(null);return true;
  }catch(e){setError(String(e));return false}finally{setBusy(false)}
 }
 const materials=data.materials.filter(m=>m.goalId===goal?.id);
 const latest=<T extends {id:string}>(items:T[])=>items.filter((item,i)=>items.findIndex(other=>other.id===item.id)===i);
 const titles={goals:"目标管理",jobs:"岗位管理",resumes:"简历管理"};
 const subtitles={
   goals:"设定求职方向、准备周期与每周可用时间预算，所有计划排期均基于当前目标计算。",
   jobs:"管理目标岗位的公司、名称与 JD 原文，差距诊断与定向简历均按版本引用。",
   resumes:"集中管理基础简历材料、岗位定向投递草稿与项目经历深挖。",
 };
 const goalJobs=goal?latest(data.jobs.filter(j=>j.goalId===goal.id)):[];
 const personalMaterials=latest(materials.filter(m=>m.kind!=="jd"));
 const weeklyTotal=goal?.calendar?.weeklyMinutes.reduce((a,b)=>a+b,0)??0;

 return <section className="stack">
   <header className="page-header">
     <div>
       <div className="eyebrow">核心准备</div>
       <h2>{titles[section]}</h2>
       <p className="muted">{subtitles[section]}</p>
     </div>
     {!editor&&<div className="button-row">
       {section==="goals"&&<button className="primary" disabled={busy} onClick={()=>{setProposed(null);setEditor({kind:"goal"})}}>新建目标</button>}
       {goal&&section==="jobs"&&<button className="primary" disabled={generating} onClick={()=>setEditor({kind:"job"})}>添加岗位</button>}
     </div>}
   </header>

   {error&&<p role="alert">{error}</p>}

   {!goal&&!editor&&<section className="card stack">
     <h3>{section==="goals"?"选择已有目标，或新建一个准备目标":"请先选择准备目标"}</h3>
     <p className="muted">{section==="goals"?"你可以在左上角切换已有目标，点击右上角「新建目标」，或在教练对话中直接梳理。":"在左上角「当前目标」选择或创建一个求职目标后，即可在此管理对应的岗位与个人材料。"}</p>
     {section==="goals"&&data.goals.length>0&&<div className="stack">
       {data.goals.map(item=><article className="attempt" key={item.id}>
         <div className="section-heading">
           <strong>{item.name}</strong>
           <span className="badge">{item.calendar?`${item.calendar.startDate} 至 ${item.calendar.endDate}`:"未设时间预算"}</span>
         </div>
         {item.description&&<p className="muted preserve">{item.description}</p>}
         <div className="button-row"><button onClick={()=>onSelect(item.id)}>设为当前目标</button></div>
       </article>)}
     </div>}
   </section>}

   {editor?<div className="stack">
     <div className="button-row"><button onClick={()=>{setEditor(null);setProposed(null)}}>返回</button></div>
     {editor.kind==="goal"&&(proposed&&editor.goal?<div className="stack"><GoalChanges input={proposed.input} preview={proposed.preview}/><div className="button-row"><button className="primary" disabled={busy} onClick={()=>save("updateGoal",()=>budgetChange(proposed.input,proposed.preview))}>确认保存</button></div></div>:
     <GoalForm key={editor.goal?.id??"new"} busy={busy} initial={editor.goal} onSave={async raw=>{try{const input=goalSchema.parse(raw);new Intl.DateTimeFormat("zh-CN",{timeZone:input.timezone});if(input.calendar)validateCalendar(input.calendar);if(editor.goal){
     const active=(await goalPlans(editor.goal.id)).find(p=>p.status==="active");
     const today=new Intl.DateTimeFormat("sv-SE",{timeZone:input.timezone,year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
     const start=input.calendar?.startDate??today;
     const update={id:editor.goal.id,expectedVersion:editor.goal.version,expectedPlan:active?{id:active.id,version:active.version}:null,goal:input,fromDate:fromDate||(start>today?start:today)};
     setProposed({input:update,preview:await budgetPreview(update)});
     }else await save("createGoal",()=>input)}catch(e){setError(String(e))}}}>{editor.goal&&<label>未完成任务重新排期的起始日期<input type="date" value={fromDate} onChange={e=>setFromDate(e.target.value)}/></label>}</GoalForm>)}
     {goal&&editor.kind==="job"&&<JobEditor goalId={goal.id} job={editor.job} jdMaterial={materials.find(m=>m.id===editor.job?.jdMaterialId)} busy={busy} onCancel={()=>setEditor(null)} onSave={i=>save("saveJob",()=>jobSchema.parse(i))}/>}
     {goal&&editor.kind==="material"&&<MaterialEditor goalId={goal.id} material={editor.material} kinds={["resume","background","project","reference"]} busy={busy} onCancel={()=>setEditor(null)} onSave={i=>save("saveMaterial",()=>materialSchema.parse(i))}/>}
   </div>:goal&&<>
     {section==="goals"&&<>
       <section className="card stack">
         <div className="section-heading">
           <div>
             <h3>{goal.name}</h3>
             <small className="muted">时区 {goal.timezone} · 版本 v{goal.version}</small>
           </div>
           <span className={goal.calendar?"badge badge-success":"badge badge-warn"}>{goal.calendar?`每周 ${weeklyTotal} 分钟`:"待补充时间预算"}</span>
         </div>
         <p className="preserve">{goal.description||"尚未填写目标说明。"}</p>
         {goal.calendar?<div className="stack">
           <p className="muted">准备周期：{goal.calendar.startDate} 至 {goal.calendar.endDate}{Object.keys(goal.calendar.exceptions).length>0?` · 含 ${Object.keys(goal.calendar.exceptions).length} 个例外日期`:""}</p>
           <div className="day-pills">
             {goal.calendar.weeklyMinutes.map((mins,idx)=><div className="day-pill" key={weekNames[idx]}><span className="muted">{weekNames[idx]}</span><strong>{mins}m</strong></div>)}
           </div>
         </div>:<p className="notice">当前尚未设置时间预算。你可以先整理岗位和经历，稍后点击下方按钮补充周期与每日可用时长。</p>}
         <div className="button-row">
           <button className="primary" disabled={generating} onClick={()=>{setFromDate("");setEditor({kind:"goal",goal})}}>编辑目标与预算</button>
           <button disabled={generating} onClick={()=>openPlan(goal.id)}>前往计划排期</button>
         </div>
       </section>
       {data.goals.length>1&&<section className="card stack">
         <h3>全部准备目标（{data.goals.length}）</h3>
         {data.goals.map(item=><article className="attempt" key={item.id}>
           <div className="section-heading">
             <strong>{item.name}</strong>
             {item.id===goal.id?<span className="badge badge-accent">当前使用</span>:<button onClick={()=>onSelect(item.id)}>设为当前目标</button>}
           </div>
           {item.description&&<p className="muted preserve">{item.description}</p>}
         </article>)}
       </section>}
     </>}

     {section==="jobs"&&<>
       {!goalJobs.length&&<section className="card stack">
         <h3>还没有录入目标岗位</h3>
         <p className="muted">点击右上角「添加岗位」粘贴或导入 JD，也可以直接在教练对话中发送岗位描述。</p>
       </section>}
       {goalJobs.map(job=>{
         const jdVersions=materials.filter(m=>m.id===job.jdMaterialId);
         const latestJd=jdVersions[0];
         return <article className="card stack" key={job.id}>
           <div className="section-heading">
             <div>
               <h3>{[job.company,job.title].filter(Boolean).join(" · ")}</h3>
               <small className="muted">岗位 v{job.version}{latestJd?` · JD v${latestJd.version} · 来源：${latestJd.source}`:""}</small>
             </div>
             <span className="badge badge-accent">{latestJd?`${latestJd.content.length} 字`:"JD"}</span>
           </div>
           {latestJd&&<details><summary>查看 JD 正文预览</summary><p className="preserve">{latestJd.content}</p></details>}
           <div className="button-row">
             <button disabled={generating} onClick={()=>setEditor({kind:"job",job})}>{job.company} · {job.title}</button>
             {jdVersions.filter(m=>m.originalFile).map(m=><button key={m.version} onClick={()=>void exportVersion(goal.id,"material",m.id,m.version).catch(e=>setError(String(e)))}>导出 JD 原件 v{m.version}</button>)}
           </div>
         </article>;
       })}
     </>}

     {section==="resumes"&&<>
       <div className="filter-bar" role="group" aria-label="简历模块筛选">
         {([["all","全部模块"],["materials",`基础材料（${personalMaterials.length}）`],["tailored","定向投递简历"],["projects","项目经历深挖"]] as const).map(([id,label])=>
           <button key={id} type="button" className="filter-pill" aria-pressed={resumeTab===id} onClick={()=>setResumeTab(id)}>{label}</button>)}
       </div>

       {(resumeTab==="all"||resumeTab==="materials")&&<section className="card stack">
         <div className="section-heading">
           <div>
             <h3>基础简历与个人材料</h3>
             <p className="muted">归档你的基础简历、校园/工作经历或参考资料，保留每次修订版本与导入原件。</p>
           </div>
           <button className="primary" disabled={generating} onClick={()=>setEditor({kind:"material"})}>添加材料</button>
         </div>
         {!personalMaterials.length&&<p className="muted">暂未添加个人材料。可以导入 PDF / Markdown 简历，或先手写一段校园、实习与项目经历。</p>}
         {personalMaterials.map(material=><details key={material.id}>
           <summary>{materialLabels[material.kind]} · {material.title} · v{material.version}</summary>
           <div className="stack">
             {materials.filter(m=>m.id===material.id).map(m=><div className="attempt" key={m.version}>
               <div className="section-heading">
                 <strong>v{m.version} · 来源：{m.source}</strong>
                 {m.originalFile&&<button onClick={()=>void exportVersion(goal.id,"material",m.id,m.version).catch(e=>setError(String(e)))}>导出原件 · {m.originalFile.name}</button>}
               </div>
               <p className="preserve">{m.content}</p>
             </div>)}
             <div className="button-row">
               <button disabled={generating} onClick={()=>setEditor({kind:"material",material})}>修订材料</button>
             </div>
           </div>
         </details>)}
       </section>}

       {(resumeTab==="all"||resumeTab==="tailored")&&<Resumes key={goal.id} goal={goal} jobs={data.jobs} materials={materials} onBusy={v=>{setGenerating(v);onBusy(v)}}/>}
       {(resumeTab==="all"||resumeTab==="projects")&&<ProjectPanel key={"projects-"+goal.id} goalId={goal.id} disabled={generating} discuss={id=>discuss(goal.id,id)} openPlan={()=>openPlan(goal.id)}/>}
     </>}
   </>}
 </section>;
}
