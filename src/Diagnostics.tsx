import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { DiagnosticEditor } from "./ui/DiagnosticEditor";
import { diagnosticSchema, type Diagnostic, type DiagnosticInput } from "./core/diagnostics";
import type { DiagnosticProposal } from "./core/diagnostic-proposals";
import type { Material } from "./core/materials";
import type { Goal } from "./core/models";
import { assessCapability, type Attempt } from "./core/progress";
import type { AssessmentRevision } from "./core/assessments";
import { diagnosticDraft, planWrite, goalPlans } from "./planning";

interface History { diagnostics: Diagnostic[]; proposals: DiagnosticProposal[] }
type Record = Attempt & { assessments: AssessmentRevision[] };
const labels = {unverified:"待验证", needs_prompt:"需要提示", independent:"可独立作答", transfer:"可应对变式"};
const selfLabels = {unknown:"不确定", needs_practice:"需要补强", familiar:"熟悉"};

function capabilityBadge(level: keyof typeof labels) {
  if (level === "transfer" || level === "independent") return "badge badge-success";
  if (level === "needs_prompt") return "badge badge-warn";
  return "badge";
}

export function Diagnostics({goal,materials,missing,changed,openPlan}:{openPlan:()=>void;goal?:Goal;materials:Material[];missing:string[];changed:()=>void}){
  const [history,setHistory]=useState<History>({diagnostics:[],proposals:[]});
  const [attempts,setAttempts]=useState<Attempt[]>([]);
  const [edit,setEdit]=useState<DiagnosticProposal|"manual"|null>(null);
  const [error,setError]=useState(""),[busy,setBusy]=useState(false),[revision,refresh]=useState(0);
  useEffect(()=>{
    if(!goal)return;
    let live=true;
    void Promise.all([invoke<History>("diagnosis_history",{goalId:goal.id}),invoke<Record[]>("practice_records",{goalId:goal.id})])
      .then(([h,rows])=>{if(live){setHistory(h);setAttempts(rows.map(row=>({...row,assessment:row.assessments[0]})))}})
      .catch(e=>{if(live)setError(String(e))});
    return ()=>{live=false};
  },[goal?.id,goal?.version,revision]);
  const latest=history.diagnostics[0];
  if(!goal||missing.length)return <section className="stack">
    <header className="page-header"><div><div className="eyebrow">日常推进</div><h2>初始诊断</h2></div></header>
    <section className="card stack"><h3>准备资料待补充</h3><p className="muted">请先在教练中补充{missing.join("、")}，再对照岗位要求建立差距诊断。</p></section>
  </section>;
  const save=async(raw:DiagnosticInput)=>{
    setBusy(true);setError("");
    try{const input=diagnosticSchema.parse(raw);await invoke("save_preparation",{action:"saveDiagnostic",input,operationId:crypto.randomUUID()});refresh(n=>n+1);changed();return true}
    catch(e){setError(String(e));return false}finally{setBusy(false)}
  };
  return <section className="stack">
    <header className="page-header">
      <div>
        <div className="eyebrow">岗位要求对照</div>
        <h2>初始诊断</h2>
        <p className="muted">将岗位要求拆解为可验证的能力主题，区分个人主观自述与真实作答证据。</p>
      </div>
      {!edit&&<button className="primary" onClick={()=>setEdit("manual")}>{latest?"修订诊断":"手动建立诊断"}</button>}
    </header>
    {error&&<p role="alert">{error}</p>}
    {edit?<DiagnosticEditor goalId={goal.id} initial={latest} proposal={edit==="manual"?undefined:edit} busy={busy}
      materials={materials.filter((m,i,ms)=>m.goalId===goal.id&&ms.findIndex(v=>v.id===m.id)===i)} onSave={save} onCancel={()=>setEdit(null)}/>:
    <>
      {history.proposals.length===0&&!latest&&<section className="card stack">
        <h3>尚未建立初始诊断</h3>
        <p className="muted">可以请教练对照岗位 JD 和你的经历生成诊断草案，也可以点击右上角「手动建立诊断」自行梳理。</p>
      </section>}
      {history.proposals.map(p=>{
        const adopted=history.diagnostics.some(d=>d.modelProposal?.id===p.id),stale=p.baseGoalVersion!==goal.version;
        return <details key={p.id} open={!adopted&&!stale||undefined}>
          <summary>
            <span className="task-summary-row">
              <span>模型草案 · {p.items.length} 个主题</span>
              <span className={adopted?"badge badge-success":stale?"badge":"badge badge-warn"}>{adopted?"已采用":stale?"依据已变化":"待审阅"}</span>
            </span>
          </summary>
          <p className="preserve">{p.reason}</p>
          <div className="button-row">
            <button className="primary" disabled={stale||adopted} onClick={()=>setEdit(p)}>审阅并补充自述</button>
          </div>
        </details>;
      })}
      {latest&&<DiagnosticPlanForm key={latest.version} goal={goal} diagnostic={latest} openPlan={openPlan}/>}
      {history.diagnostics.map(d=><section className="card stack" key={d.version}>
        <details open={d.version===latest?.version}>
          <summary>诊断 v{d.version} · {d.reason}</summary>
          <div className="stack">
            {d.items.map(item=>{
              const cap=assessCapability(item.topicId,attempts);
              return <article className="attempt" key={item.id}>
                <div className="section-heading">
                  <h3>{item.topicId}</h3>
                  <div className="page-header-meta">
                    <span className="badge">个人自述 · {selfLabels[item.selfReport]}</span>
                    <span className={capabilityBadge(cap)}>当前作答证据 · {labels[cap]}</span>
                  </div>
                </div>
                <p className="preserve">{item.requirement}</p>
                {item.source&&<blockquote>{item.source.quote}</blockquote>}
                <p className="muted">{item.sourceNote}</p>
                <p className="preserve"><strong>验证题 · </strong>{item.question}</p>
              </article>;
            })}
          </div>
        </details>
      </section>)}
    </>}
  </section>;
}

function DiagnosticPlanForm({goal,diagnostic,openPlan}:{goal:Goal;diagnostic:Diagnostic;openPlan:()=>void}){
 const [selected,choose]=useState<string[]>([]),[minutes,setMinutes]=useState(25),[date,setDate]=useState(goal.calendar?.startDate??""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 if(!goal.calendar)return <p className="notice">补充时间预算后，可把诊断主题直接排进复习计划。</p>;
 const submit=async()=>{setBusy(true);setError("");try{
   const active=(await goalPlans(goal.id)).find(p=>p.status==="active");
   const draft=await diagnosticDraft({goalId:goal.id,diagnosticVersion:diagnostic.version,plan:active?{id:active.id,version:active.version}:null,itemIds:selected,minutesPerItem:minutes,earliestDate:date});
   await planWrite("savePlanDraft",draft);openPlan();
 }catch(e){setError(String(e))}finally{setBusy(false)}};
 return <details className="card">
   <summary>选择主题安排验证练习</summary>
   <div className="stack">
     <div className="model-efforts">
       {diagnostic.items.map(item=><label className="check" key={item.id}><input type="checkbox" checked={selected.includes(item.id)} onChange={e=>choose(e.target.checked?[...selected,item.id]:selected.filter(id=>id!==item.id))}/>{item.topicId}</label>)}
     </div>
     <div className="form-row">
       <label>最早日期<input type="date" min={goal.calendar.startDate} max={goal.calendar.endDate} required value={date} onChange={e=>setDate(e.target.value)}/></label>
       <label>每项分钟数<input type="number" min="1" max="1440" required value={minutes} onChange={e=>setMinutes(Number(e.target.value))}/></label>
     </div>
     {error&&<p role="alert">{error}</p>}
     <div className="button-row">
       <button className="primary" disabled={busy||!selected.length} onClick={()=>void submit()}>生成验证计划草稿</button>
     </div>
   </div>
 </details>;
}
