import {useState,useEffect} from "react";
import {invoke} from "@tauri-apps/api/core";
import {chat} from "./agent";
import {command} from "./library";
import {listModels} from "./models";
import type {ModelProfile} from "./core/model-settings";
import type {Goal} from "./core/models";
import type {Job} from "./core/jobs";
import type {Material} from "./core/materials";
import {resumeRevisionSchema,type TailoredResume} from "./core/tailored-resumes";
import {planWrite} from "./planning";

const load=(goalId:string)=>invoke<TailoredResume[]>("resume_history",{goalId});
export const exportVersion=(goalId:string,kind:"resume"|"material",id:string,version:number)=>invoke<boolean>("export_version",{goalId,kind,id,version});
export function Resumes({goal,jobs,materials,onBusy}:{goal:Goal;jobs:Job[];materials:Material[];onBusy:(busy:boolean)=>void}){
 const [rows,setRows]=useState<TailoredResume[]>([]),[models,setModels]=useState<ModelProfile[]>([]),[jobId,setJob]=useState(""),[baseId,setBase]=useState(""),[modelId,setModel]=useState("");
 const [run,setRun]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState(""),[version,refresh]=useState(0),[reply,setReply]=useState("");
 useEffect(()=>{let live=true;void Promise.all([load(goal.id),listModels()]).then(([r,m])=>{if(live){setRows(r);setModels(m.filter(p=>p.capabilitiesTestedAt))}},e=>{if(live)setError(String(e))});return()=>{live=false}},[goal.id,version]);
 const bases=materials.filter((m,i)=>m.kind==="resume"&&materials.findIndex(x=>x.id===m.id)===i);
 const scopeJobs=jobs.filter((j,i)=>j.goalId===goal.id&&jobs.findIndex(x=>x.id===j.id)===i);
 const base=bases.find(m=>m.id===baseId),job=scopeJobs.find(j=>j.id===jobId),model=models.find(m=>m.id===modelId);
 const jd=materials.find(m=>m.id===job?.jdMaterialId);
 const gen=async()=>{
   if(busy||!base||!job||!jd||!model)return;
   setBusy(true);onBusy(true);setError("");setReply("");
   try{
     const cid=await command<string>("create",{goalId:goal.id}),title=("定向简历 · "+job.company+" "+job.title).slice(0,58);
     await command("title",{id:cid,goalId:goal.id,title});
     const message="请为"+job.company+"的"+job.title+"生成定向简历草稿。使用基础简历《"+base.title+"》，依据岗位要求、本人经历和已记录的能力证据整理匹配点与缺口。";
     await chat(message,{start:setRun,delta:setReply,tool(){}},false,model,{}, {id:cid,title,goalId:goal.id},[],{jobId:job.id,jobVersion:job.version,jdMaterialVersion:jd.version,baseMaterialId:base.id,baseMaterialVersion:base.version});
   }catch(e){setError(String(e))}finally{setBusy(false);onBusy(false);setRun(0);refresh(n=>n+1)}
 };
 const latest=rows.filter((r,i)=>rows.findIndex(x=>x.id===r.id)===i);
 return <section className="card stack">
   <div>
     <h2>定向投递简历</h2>
     <p className="muted">选择目标岗位与一份基础简历，由教练严格引用版本化材料生成定向草稿，不虚构未录入经历。</p>
   </div>
   <div className="form-row">
     <label>岗位<select aria-label="定向简历岗位" disabled={busy} value={jobId} onChange={e=>setJob(e.target.value)}><option value="">选择岗位</option>{scopeJobs.map(j=><option key={j.id} value={j.id}>{j.company} · {j.title}</option>)}</select></label>
     <label>基础简历<select aria-label="定向简历基础材料" disabled={busy} value={baseId} onChange={e=>setBase(e.target.value)}><option value="">选择基础简历</option>{bases.map(m=><option key={m.id} value={m.id}>{m.title} · v{m.version}</option>)}</select></label>
     <label>生成模型<select aria-label="定向简历模型" disabled={busy} value={modelId} onChange={e=>setModel(e.target.value)}><option value="">选择已验证工具调用的模型</option>{models.map(m=><option key={m.id} value={m.id}>{m.name} · {m.model}</option>)}</select></label>
   </div>
   <div className="button-row">
     <button className="primary" disabled={busy||!job||!jd||!base||!model} onClick={()=>void gen()}>生成定向简历</button>
     {busy&&<button className="danger" disabled={!run} onClick={()=>void invoke("cancel",{id:run})}>停止生成</button>}
   </div>
   {error&&<p role="alert">{error}</p>}
   {busy&&<div className="notice" role="status"><p className="preserve">{reply||"正在结合 JD 与个人材料整理定向简历…"}</p></div>}
   {latest.map(r=><ResumeCard key={r.id+":"+r.version} resume={r} history={rows.filter(x=>x.id===r.id&&x.version<r.version)} materials={materials} jobs={jobs} refresh={()=>refresh(v=>v+1)}/>)}
 </section>;
}
function ResumeCard({resume,history,jobs,materials,refresh}:{resume:TailoredResume;history:TailoredResume[];jobs:Job[];materials:Material[];refresh:()=>void}){
 const [edit,setEdit]=useState(false),[title,setTitle]=useState(resume.title),[content,setContent]=useState(resume.content),[status,setStatus]=useState(resume.status),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const r=resume,t=r.target,job=jobs.find(j=>j.id===t.jobId&&j.version===t.jobVersion);
 const stale=jobs.some(j=>j.id===t.jobId&&j.version>t.jobVersion)||materials.some(m=>m.id===t.baseMaterialId&&m.version>t.baseMaterialVersion||m.id===r.jdMaterialId&&m.version>t.jdMaterialVersion);
 const save=async()=>{setBusy(true);try{await planWrite("reviseTailoredResume",resumeRevisionSchema.parse({id:r.id,goalId:r.goalId,expectedVersion:r.version,title,content,status}));refresh()}catch(e){setError(String(e))}finally{setBusy(false)}};
 const download=(v:number)=>void exportVersion(r.goalId,"resume",r.id,v).catch(e=>setError(String(e)));
 return <article className="attempt stack">
   <div className="section-heading">
     <div>
       <h3>{r.title} · v{r.version}</h3>
       <small className="muted">{job?.company} · {job?.title} · JD v{t.jdMaterialVersion} · 基础简历 v{t.baseMaterialVersion}</small>
     </div>
     <span className={r.status==="submitted"?"badge badge-success":"badge badge-warn"}>{r.status==="submitted"?"本人已标记投递":"草稿"}</span>
   </div>
   {stale&&<p className="notice">来源材料已有更新，可按需重新生成。</p>}
   {edit?<form className="form" onSubmit={e=>{e.preventDefault();void save()}}>
     <label>名称<input required maxLength={200} value={title} onChange={e=>setTitle(e.target.value)}/></label>
     <label>正文<textarea required rows={10} value={content} maxLength={30000} onChange={e=>setContent(e.target.value)}/></label>
     <label>状态<select value={status} onChange={e=>setStatus(e.target.value as typeof status)}><option value="draft">草稿</option><option value="submitted">本人已投递</option></select></label>
     <div className="button-row">
       <button className="primary" disabled={busy}>保存修订</button>
       <button type="button" onClick={()=>setEdit(false)}>取消</button>
     </div>
   </form>:<div className="stack">
     <p className="preserve">{r.content}</p>
     <div className="button-row">
       <button onClick={()=>setEdit(true)}>修改或标记投递</button>
       <button onClick={()=>download(r.version)}>导出简历 Markdown</button>
     </div>
   </div>}
   {error&&<p role="alert">{error}</p>}
   <details><summary>生成依据与缺口</summary>
     <p className="preserve">{r.rationale}</p>
     {r.gaps.length>0&&<ul>{r.gaps.map((g,i)=><li key={i}>{g}</li>)}</ul>}
     {r.sources.map((s,i)=><blockquote key={i}>{materials.find(m=>m.id===s.materialId)?.title} v{s.version} · {s.quote}</blockquote>)}
     <small className="muted">{r.capabilities.map(c=>c.topicId+" · "+c.level).join("，")}　模型 {r.modelRun.modelId} v{r.modelRun.modelVersion}</small>
   </details>
   {history.map(old=><details key={old.version}><summary>v{old.version} · {old.title}</summary><p className="preserve">{old.content}</p><div className="button-row"><button onClick={()=>download(old.version)}>导出 v{old.version}</button></div></details>)}
 </article>;
}
