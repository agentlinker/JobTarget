import {useEffect,useState} from "react";
import {invoke} from "@tauri-apps/api/core";
import {diagnosticSchema,type Diagnostic} from "./core/diagnostics";
import type {DiagnosticProposal} from "./core/diagnostic-proposals";
import type {Goal} from "./core/models";
import type {Material} from "./core/materials";
import type {Run} from "./agent";
import {DiagnosticEditor} from "./ui/DiagnosticEditor";

export function ChatDiagnosis({goal,materials,rows,busy,changed}:{goal:Goal;materials:Material[];rows:Run[];busy:boolean;changed:()=>void}){
  const [history,setHistory]=useState<{proposals:DiagnosticProposal[];diagnostics:Diagnostic[]}>({proposals:[],diagnostics:[]});
  const [editing,setEditing]=useState<DiagnosticProposal>(),[saving,setSaving]=useState(false),[error,setError]=useState("");
  const [revision,refresh]=useState(0);
  useEffect(()=>{
    let live=true;
    invoke<typeof history>("diagnosis_history",{goalId:goal.id}).then(h=>{if(live)setHistory(h)},e=>{if(live)setError(String(e))});
    return()=>{live=false};
  },[goal.id,rows,revision]);
  const latest=materials.filter((m,i,ms)=>m.goalId===goal.id&&ms.findIndex(v=>v.id===m.id)===i);
  return <>{error&&<p role="alert">{error}</p>}{editing?
    <DiagnosticEditor goalId={goal.id} proposal={editing} materials={latest} busy={busy||saving} onCancel={()=>setEditing(undefined)} onSave={async raw=>{
      setSaving(true);setError("");
      try{await invoke("save_preparation",{action:"saveDiagnostic",input:diagnosticSchema.parse(raw),operationId:crypto.randomUUID()});setEditing(undefined);refresh(n=>n+1);changed();return true}
      catch(e){setError(String(e));return false}finally{setSaving(false)}
    }}/>:history.proposals.filter(p=>rows.some(r=>r.runId===p.modelRun.runId)).map(p=>{
      if(history.diagnostics.some(d=>d.modelProposal?.id===p.id))return <details className="turn-details" key={p.id}><summary>诊断已保存 · {p.items.length} 个主题</summary><p>{p.reason}</p></details>;
      const stale=p.baseGoalVersion!==goal.version;
      return <article className="intake-card" key={p.id}>
        <div className="section-heading">
          <strong>待审阅的差距诊断</strong>
          <span className={stale?"badge badge-warn":"badge badge-accent"}>{stale?"依据已变化":`${p.items.length} 个主题`}</span>
        </div>
        <p>{p.reason}</p>
        <div className="stack">{p.items.map(i=><div className="attempt" key={i.id}><strong>{i.topicId}</strong><p>{i.requirement} · {i.question}</p></div>)}</div>
        <div className="button-row">
          <button className="primary" disabled={busy||stale} onClick={()=>setEditing(p)}>在聊天中审阅诊断</button>
        </div>
        {stale&&<p className="muted">依据已变化，请重新生成诊断草案。</p>}
      </article>
    })}</>;
}
