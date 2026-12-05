import {useEffect,useState} from "react";
import {ProjectsView} from "./ui/ProjectsView";
import {projectSchema,briefRevisionSchema} from "./core/projects";
import {goalPlans,planWrite} from "./planning";
import {projectDraft,projectHistory,type ProjectHistory} from "./project-workspace";
import type {Plan} from "./core/models";

export function ProjectPanel({goalId,discuss,openPlan,disabled}:{goalId:string;discuss:(id:string)=>Promise<void>;openPlan:()=>void;disabled:boolean}){
 const [data,setData]=useState<ProjectHistory>({projects:[],projectBriefs:[]}),[plan,setPlan]=useState<Plan>(),[rev,refresh]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState("");
 useEffect(()=>{let live=true;void Promise.all([projectHistory(goalId),goalPlans(goalId)]).then(([data,plans])=>{if(live){setData(data);setPlan(plans.find(p=>p.status==="active"))}},e=>{if(live)setError(String(e))});return()=>{live=false}},[goalId,rev]);
 async function run(action:()=>Promise<unknown>){setError("");setBusy(true);try{await action();refresh(n=>n+1);return true}catch(e){setError(String(e));return false}finally{setBusy(false)}}
 return <>{error&&<p role="alert">{error}</p>}<ProjectsView goalId={goalId} projects={data.projects} briefs={data.projectBriefs} busy={busy||disabled}
 onDiscuss={p=>void run(()=>discuss(p.id))} onSave={v=>run(()=>planWrite("saveProject",projectSchema.parse(v)))}
 onRevise={v=>run(()=>planWrite("reviseProjectBrief",briefRevisionSchema.parse(v)))}
 practice={{plan,busy:busy||disabled,onPropose:v=>run(async()=>{await planWrite("savePlanDraft",await projectDraft(goalId,v));openPlan()})}}/></>;
}
