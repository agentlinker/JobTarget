import {GoalChanges} from "./ui/GoalChanges";
import type {GoalUpdatePreview} from "./core/goal-updates";
import type { IntakeProposal } from "./core/intake";

const kindLabels = {
  goal: "求职目标",
  job: "目标岗位与 JD",
  material: "个人经历材料",
  budget: "时间预算更新",
} as const;

export function IntakeCard({card,busy,settle}:{card:IntakeProposal;busy:boolean;settle:(confirm:boolean)=>void}){
  const input=card.input;
  const goal=input.kind==="goal"?input.goal:input.kind==="budget"?input.update.goal:null;
  const title=input.kind==="job"?[input.company,input.title].filter(Boolean).join(" · "):input.kind==="material"?input.title:goal?.name;
  const preview=(input as typeof input & {preview?:GoalUpdatePreview}).preview;
  const body=input.kind==="budget"&&preview?<GoalChanges input={input.update} preview={preview}/>:goal?<><p className="preserve">{goal.description}</p>{goal.calendar&&<p className="muted">{goal.calendar.startDate} 至 {goal.calendar.endDate}，周日至周六分别 {goal.calendar.weeklyMinutes.join("、")} 分钟，时区 {goal.timezone}。{Object.entries(goal.calendar.exceptions).map(([day,n])=>day+" "+n+" 分钟").join("；")}</p>}</>:<p className="preserve">{"content" in input?input.content:""}</p>;
  if(card.status!=="pending")return <details className="turn-details"><summary>{card.status==="confirmed"?"已保存":"已取消"} · {kindLabels[input.kind]} · {title}</summary>{body}</details>;
  return <div className="intake-card">
    <div className="section-heading">
      <strong>请确认 · {title}</strong>
      <span className="badge badge-accent">{kindLabels[input.kind]}</span>
    </div>
    {body}
    <div className="button-row">
      <button className="primary" disabled={busy} onClick={()=>settle(true)}>确认保存</button>
      <button disabled={busy} onClick={()=>settle(false)}>取消</button>
    </div>
  </div>;
}
