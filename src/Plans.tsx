import {todayTasks} from "./core/today-tasks";
import {ReplanPreview} from "./ui/ReplanPreview";
import {DailyReviewView} from "./ui/DailyReviewView";
import {dailyDraft,writeDay} from "./review-workspace";
import {TaskStatusControls} from "./ui/TaskStatusControls";
import {PlanStatusControls} from "./ui/PlanStatusControls";
import {changesFor,taskChange} from "./planning";
import type {ChangeReference} from "./core/progress-actions";
import {useEffect,useState} from "react";
import type {Goal,Plan,PlanInput,Task} from "./core/models";
import {PlanEditor} from "./ui/PlanEditor";
import {GanttView} from "./ui/GanttView";
import {goalPlans,moveDraft,planWrite,scheduleDraft} from "./planning";
import {invoke} from "@tauri-apps/api/core";

const planStatusLabels = { active: "已启用", draft: "草稿", archived: "已归档", completed: "已结束" } as const;
const taskStatusLabels = { pending: "待办", in_progress: "进行中", done: "已完成", skipped: "已跳过", cancelled: "已取消" } as const;
const taskKindLabels = { reading: "资料阅读", practice: "练习", verification: "独立验证", project: "项目准备", review: "复习" } as const;

function taskBadgeClass(status: Task["status"]) {
  if (status === "done") return "badge badge-success";
  if (status === "in_progress") return "badge badge-accent";
  if (status === "pending") return "badge badge-warn";
  return "badge";
}

export function Plans({discuss,goal,missing,changed,todayOnly,openPlan}:{discuss:(planId:string,taskId:string)=>Promise<void>;openPlan:()=>void;goal?:Goal;missing:string[];changed:()=>void;todayOnly:boolean}){
  const [plans,setPlans]=useState<Plan[]>([]),[selected,select]=useState(""),[edit,setEdit]=useState(false),[locked,setLocked]=useState<string[]>([]);
  const [error,setError]=useState(""),[busy,setBusy]=useState(false),[refresh,reload]=useState(0);
  const [changes,setChanges]=useState<ChangeReference[]>([]);
  const [actual,setActual]=useState<{[id:string]:string}>({});
  const [taskFilter,setTaskFilter]=useState<"all"|"open"|"settled">("all");
  useEffect(()=>{let live=true;if(goal)void Promise.all([goalPlans(goal.id),changesFor(goal.id)]).then(([p,c])=>{if(live){setPlans(p);setChanges(c)}},e=>{if(live)setError(String(e))});return()=>{live=false}},[goal?.id,goal?.version,refresh]);
  const active=plans.find(p=>p.status==="active"),plan=todayOnly?active:plans.find(p=>p.id===selected)??plans.find(p=>p.status==="draft")??active??plans[0];
  const calendar=goal?.calendar,minimum=calendar?.startDate??"";
  const run=async(work:()=>Promise<string>)=>{setBusy(true);setError("");try{const id=await work();select(id);setEdit(false);reload(n=>n+1);changed()}catch(e){setError(String(e))}finally{setBusy(false)}};

  if(!goal||(!todayOnly&&missing.length)||!calendar){
    const need=[...missing,...(calendar?[]:["时间预算"])].join("、");
    return <section className="stack">
      <header className="page-header">
        <div>
          <div className="eyebrow">日常推进</div>
          <h2>{todayOnly?"今天":"复习计划"}</h2>
        </div>
      </header>
      <section className="card stack">
        <h3>准备信息尚未齐备</h3>
        <p className="muted">请先补充{need}，之后即可按可用时间生成排期与每日待办。</p>
      </section>
    </section>;
  }

  const openEditor=async()=>{try{const ids=active?await invoke<string[]>("plan_evidence_tasks",{goalId:goal.id,planId:active.id}):[];setLocked([...ids,...active?.tasks.filter(t=>t.status!=="pending").map(t=>t.id)??[]]);setEdit(true)}catch(e){setError(String(e))}};
  const save=async(input:PlanInput,date:string)=>run(async()=>{
    const draft=await scheduleDraft(goal,input,active,active?date:minimum);
    return planWrite("savePlanDraft",{...draft,replace:plan?.status==="draft"?{id:plan.id,version:plan.version}:null});
  });
  const today=new Intl.DateTimeFormat("sv-SE",{timeZone:goal.timezone,year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const queue=todayTasks(active?.tasks??[],today);

  const card=(p:Plan,t:Task,defaultOpen=false)=>{
    const inactive=t.status==="done"||t.status==="skipped"||t.status==="cancelled";
    return <details key={t.id} open={defaultOpen||undefined} className={inactive&&!todayOnly?"task-card task-card-inactive":"task-card"}>
      <summary>
        <span className="task-summary-row">
          <span>{t.title} · {t.startDate} 至 {t.endDate} · {t.status==="done"?`已完成（实际 ${t.actualMinutes}m）`:`${t.minutes} 分钟`}</span>
          <span className="page-header-meta">
            <span className="badge">{t.stage} · {taskKindLabels[t.kind]}</span>
            <span className={taskBadgeClass(t.status)}>{taskStatusLabels[t.status]}</span>
          </span>
        </span>
      </summary>
      <p className="preserve">{t.rationale}</p>
      <p className="preserve"><strong>验收条件：</strong>{t.acceptance}</p>
      <p className="muted">每日排期：{t.allocations.map(a=>a.date+" "+a.minutes+" 分钟").join("、")}</p>
      <div className="button-row">
        <button disabled={busy} onClick={()=>void discuss(p.id,t.id).catch(e=>setError(String(e)))}>与教练讨论此任务</button>
        {p.status==="active"&&changes.filter(c=>c.planId===p.id&&c.taskId===t.id&&c.version===p.version&&!c.undone).map(c=><button key={c.operationId} disabled={busy} onClick={()=>run(()=>planWrite("undoChange",{goalId:goal.id,planId:p.id,expectedVersion:p.version,taskId:t.id,changeId:c.operationId}))}>撤销最近修改</button>)}
      </div>
      {p.status==="active"&&<TaskStatusControls task={t} busy={busy} onChange={change=>void run(async()=>planWrite("changeTask",taskChange(goal,p,t.id,change)))}/>}
      {t.status==="done"?<p className="muted">实际投入 {t.actualMinutes} 分钟</p>:p.status==="active"&&(t.status==="pending"||t.status==="in_progress")&&<div className="task-complete-bar">
        <label>实际投入（分钟）<input type="number" min="0" max="100000" value={actual[t.id]??""} onChange={e=>setActual({...actual,[t.id]:e.target.value})}/></label>
        <button className="primary" disabled={busy||!actual[t.id]} onClick={()=>run(()=>planWrite("completeTask",{goalId:goal.id,planId:p.id,expectedVersion:p.version,taskId:t.id,actualMinutes:Number(actual[t.id])}))}>完成任务</button>
      </div>}
    </details>;
  };

  const doneCount=plan?plan.tasks.filter(t=>t.status==="done").length:0;
  const totalCount=plan?.tasks.length??0;
  const progressPct=totalCount?Math.round((doneCount/totalCount)*100):0;
  const todayPlannedMinutes=active?.tasks.filter(t=>t.status!=="skipped"&&t.status!=="cancelled").flatMap(t=>t.allocations).filter(a=>a.date===today).reduce((s,a)=>s+a.minutes,0)??0;
  const filteredTasks=plan?plan.tasks.filter(t=>taskFilter==="all"?true:taskFilter==="open"?(t.status==="pending"||t.status==="in_progress"):(t.status==="done"||t.status==="skipped"||t.status==="cancelled")):[];

  return <section className="stack">
    <header className="page-header">
      <div>
        <div className="eyebrow">{todayOnly?"每日行动焦点":"排期与进度管理"}</div>
        <h2>{todayOnly?"今天 · "+today:"复习计划"}</h2>
      </div>
      {!todayOnly&&!edit&&<div className="button-row">
        {!!plans.length&&<select aria-label="计划版本" value={plan?.id??""} onChange={e=>select(e.target.value)}>{plans.map(p=><option key={p.id} value={p.id}>{p.title} · {planStatusLabels[p.status]}</option>)}</select>}
        <button className="primary" disabled={busy} onClick={()=>void openEditor()}>{plan?.status==="draft"?"修订草稿":active?"调整计划":"制定计划"}</button>
      </div>}
    </header>

    {error&&<p role="alert">{error}</p>}

    {edit?<PlanEditor goalId={goal.id} initial={plan?.status==="draft"?plan:active} earliestDate={minimum} lockedTaskIds={locked} busy={busy} onSave={save} onCancel={()=>setEdit(false)}/>:
    todayOnly?<>
      {plan?<>
        <div className="stat-grid">
          <div className="stat-card">
            <span className="muted">今日可执行待办</span>
            <strong>{queue.readyCount} 项</strong>
            <small>{queue.focus.length?`当前聚焦 ${queue.focus.length} 项重点任务`:"今日可执行任务已处理完毕"}</small>
          </div>
          <div className="stat-card">
            <span className="muted">今日排期容量</span>
            <strong>{todayPlannedMinutes} 分钟</strong>
            <small>按当前启用计划分配</small>
          </div>
          <div className="stat-card">
            <span className="muted">计划总进度</span>
            <strong>{doneCount} / {totalCount}</strong>
            <div className="progress-track"><div className="progress-fill" style={{width:`${progressPct}%`}}/></div>
          </div>
        </div>

        <section className="card stack">
          <div className="section-heading">
            <div>
              <h3>下一步，做这些</h3>
              <p className="muted">来自启用计划「{plan.title}」，已按前置依赖和逾期优先级排序。</p>
            </div>
            <button onClick={openPlan}>查看完整排期</button>
          </div>
          {queue.focus.map(t=>card(plan,t,true))}
          {!!queue.remaining.length&&<details><summary>其余可执行待办（{queue.remaining.length}）</summary><div className="stack">{queue.remaining.map(t=>card(plan,t))}</div></details>}
          {!!queue.blocked.length&&<section className="notice"><h3>等待前置任务</h3>{queue.blocked.map(t=><p key={t.id}>{t.title} · 先完成 {t.dependencies.map(id=>plan.tasks.find(x=>x.id===id)).filter(x=>x&&x.status!=="done").map(x=>x?.title).join("、")}</p>)}<button onClick={openPlan}>查看前置任务与排期</button></section>}
          {!queue.readyCount&&<p className="muted">今天没有可执行待办。你可以提前查看后续排期，或在下方记录今日投入复盘。</p>}
        </section>
      </>:<section className="card stack">
        <h3>还没有启用的复习计划</h3>
        <p className="muted">启用一份复习计划后，这里会自动展示当天可推进的重点任务与逾期补做项。</p>
        <div className="button-row"><button className="primary" onClick={openPlan}>前往制定或启用计划</button></div>
      </section>}

      <DailyReviewView model={{goal,active,today,busy,save:record=>run(()=>writeDay(record)),adjust:input=>run(async()=>{if(!active)throw Error("请先启用计划");const id=await dailyDraft(goal,active,input);openPlan();return id})}}/>
    </>:plan?<>
      <section className="card stack">
        <div className="section-heading">
          <div>
            <h3>{plan.title}</h3>
            <small className="muted">共 {totalCount} 项任务 · 已完成 {doneCount} 项 · 预计总投入 {plan.tasks.reduce((s,t)=>s+t.minutes,0)} 分钟</small>
          </div>
          <span className={plan.status==="active"?"badge badge-success":plan.status==="draft"?"badge badge-warn":"badge"}>{planStatusLabels[plan.status]} · v{plan.version}</span>
        </div>
        <div className="progress-track"><div className="progress-fill" style={{width:`${progressPct}%`}}/></div>
        {plan.milestones.length>0&&<div className="page-header-meta">{plan.milestones.map(m=><span className="badge" key={m.id}>里程碑：{m.title}（{m.dueDate}）</span>)}</div>}
        {plan.uncovered.length>0&&<p className="muted">本轮暂不覆盖：{plan.uncovered.join("；")}</p>}
        {plan.status==="draft"&&<>
          {plan.replan&&active&&plan.replan.sourcePlanId===active.id&&<ReplanPreview source={active} proposal={plan} calendar={calendar}/>}
          <div className="button-row">
            <button className="primary" disabled={busy} onClick={()=>run(()=>planWrite("approvePlan",{goalId:goal.id,planId:plan.id,expectedVersion:plan.version}))}>确认启用</button>
            <button className="danger" disabled={busy} onClick={()=>run(()=>planWrite("discardDraft",{goalId:goal.id,planId:plan.id,expectedVersion:plan.version}))}>舍弃草稿</button>
          </div>
        </>}
      </section>

      <section className="card stack">
        <h3>排期甘特图</h3>
        <GanttView plan={plan} onMove={(task,start,end)=>void run(async()=>planWrite("savePlanDraft",moveDraft(goal,plan,task,start,end)))}/>
      </section>

      <PlanStatusControls plan={plan} hasActive={!!active} busy={busy} onChange={status=>void run(()=>planWrite("setPlanStatus",{goalId:goal.id,planId:plan.id,expectedVersion:plan.version,status}))}/>

      <section className="card stack">
        <div className="section-heading">
          <h3>任务清单（{filteredTasks.length}）</h3>
          <div className="filter-bar" role="group" aria-label="任务状态筛选">
            {([["all",`全部任务（${plan.tasks.length}）`],["open",`未完成（${plan.tasks.filter(t=>t.status==="pending"||t.status==="in_progress").length}）`],["settled",`已完成与停用（${plan.tasks.filter(t=>t.status==="done"||t.status==="skipped"||t.status==="cancelled").length}）`]] as const).map(([id,label])=>
              <button key={id} type="button" className="filter-pill" aria-pressed={taskFilter===id} onClick={()=>setTaskFilter(id)}>{label}</button>)}
          </div>
        </div>
        {!filteredTasks.length&&<p className="muted">当前筛选条件下没有任务。</p>}
        {filteredTasks.map(t=>card(plan,t))}
      </section>
    </>:<section className="card stack">
      <h3>尚未创建复习计划</h3>
      <p className="muted">可以让教练结合岗位差距与时间预算生成草稿，也可以点击右上角「制定计划」手动编排。</p>
    </section>}
  </section>;
}
