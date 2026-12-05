import {CurrentChatFind} from "./ui/CurrentChatFind";
import {ChatDiagnosis} from "./ChatDiagnosis";
import {HistoryPage} from "./ui/HistoryView";
import {ReminderSettingsView} from "./ui/ReminderSettingsView";
import {DataView} from "./ui/DataView";
import {RestoreNotice} from "./ui/RestoreView";
import {ChatModeControls} from "./ui/ChatModeControls";
import {practiceRecords,type PracticeRecord} from "./review-workspace";
import {useChatComposer} from "./use-chat-composer";
import {ChatModelControls} from "./ui/ChatModelControls";
import {InterviewsView} from "./ui/InterviewsView";
import {ProgressComposer} from "./ui/ProgressComposer";
import {goalPlans} from "./planning";
import type {Plan} from "./core/models";
import {Plans} from "./Plans";
import React, { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import {PracticeRecovery} from "./ui/PracticeRecovery";
import type {ChatRequest} from "./core/conversations";
import { chat, history, type Run, type RecoveryAction } from "./agent";
import "./style.css";

import {ModelsView} from "./ui/ModelsView";
import {listModels} from "./models";
import type {ModelProfile} from "./core/model-settings";
import type {InferenceOptions} from "./core/inference";
import {Preparation} from "./Preparation";
import {LibraryPanel,useLibrary,command} from "./library";
import { ChatAttachments } from "./ui/ChatAttachments";
import {Diagnostics} from "./Diagnostics";
import {PracticeRecords} from "./PracticeRecords";
import { IntakeCard } from "./IntakeCards";
import type { IntakeProposal } from "./core/intake";
import { preparationReadiness } from "./core/readiness";
import type { Goal } from "./core/models";
import type { Job } from "./core/jobs";
import type { Material } from "./core/materials";

function ReadinessHelp() {
  const [visible, setVisible] = useState(false);
  return <button type="button" className="budget-help readiness-help" aria-label="如何确认这四项准备信息"
    aria-describedby="coach-readiness-info" data-visible={visible}
    onMouseEnter={() => setVisible(true)} onMouseLeave={e => setVisible(e.currentTarget.matches(":focus-visible"))}
    onFocus={() => setVisible(true)} onBlur={() => setVisible(false)} onClick={() => setVisible(true)}
    onKeyDown={e => { if (e.key === "Escape") setVisible(false); }}>
    ⓘ<span id="coach-readiness-info" role="tooltip">未打勾的项目是待补充的准备信息。你可以在对话中告诉教练你的求职目标、岗位要求、个人经历和可用时间。核对后点「确认保存」，对应项会自动打勾。教练会对照岗位要求帮你查漏补缺，按可用时间制定复习计划，并根据练习表现、完成进度和面试复盘调整后续安排。你也可以开启复习提醒。</span>
  </button>;
}

type PageId = "chat"|"goals"|"jobs"|"resumes"|"history"|"records"|"diagnosis"|"config"|"plan"|"today"|"interviews"|"data"|"reminders";

const navGroups: ReadonlyArray<{ label: string; items: ReadonlyArray<readonly [PageId, string]> }> = [
  { label: "核心准备", items: [["chat", "教练"], ["goals", "目标管理"], ["jobs", "岗位管理"], ["resumes", "简历管理"]] },
  { label: "日常推进", items: [["today", "今天"], ["plan", "复习计划"], ["diagnosis", "初始诊断"]] },
  { label: "实战闭环", items: [["records", "练习记录"], ["interviews", "面试复盘"], ["history", "历史查找"]] },
  { label: "系统设置", items: [["config", "模型设置"], ["data", "数据管理"], ["reminders", "复习提醒"]] },
];

function NavIcon({ id }: { id: PageId }) {
  const props = { "aria-hidden": true as const, focusable: "false" as const, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  switch (id) {
    case "chat": return <svg {...props}><path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z"/></svg>;
    case "goals": return <svg {...props}><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/></svg>;
    case "jobs": return <svg {...props}><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M3 12h18"/></svg>;
    case "resumes": return <svg {...props}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="M8 13h8"/><path d="M8 17h6"/></svg>;
    case "today": return <svg {...props}><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/><path d="m9 15 2 2 4-4"/></svg>;
    case "plan": return <svg {...props}><path d="M4 6h10"/><path d="M8 12h12"/><path d="M6 18h9"/><circle cx="16" cy="6" r="2"/><circle cx="6" cy="12" r="2"/><circle cx="17" cy="18" r="2"/></svg>;
    case "diagnosis": return <svg {...props}><path d="M3 12h4l2.5-6 5 12 2.5-6H21"/></svg>;
    case "records": return <svg {...props}><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>;
    case "interviews": return <svg {...props}><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v3"/><path d="M8 22h8"/></svg>;
    case "history": return <svg {...props}><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/><path d="M11 8v3l2 1.5"/></svg>;
    case "config": return <svg {...props}><rect x="4" y="4" width="16" height="16" rx="3"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 2v2"/><path d="M15 2v2"/><path d="M9 20v2"/><path d="M15 20v2"/><path d="M2 9h2"/><path d="M2 15h2"/><path d="M20 9h2"/><path d="M20 15h2"/></svg>;
    case "data": return <svg {...props}><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/></svg>;
    case "reminders": return <svg {...props}><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>;
  }
}

function App() {
 const viewport=useRef<HTMLDivElement>(null),following=useRef(true);
 const inputRef=useRef<HTMLTextAreaElement>(null);
 const [newGoalRequested,setNewGoalRequested]=useState(false);
 const [startingChat,setStartingChat]=useState(false),[goalError,setGoalError]=useState("");
 const [focusChat,setFocusChat]=useState("");
 const [sentText,setSentText]=useState("");
 const [cards,setCards]=useState<IntakeProposal[]>([]);
 const [generating,setGenerating]=useState(false);
 const [activePlan,setActivePlan]=useState<Plan>();
 const [revision,refreshData]=useState(0),[saving,setSaving]=useState(false);
 const [info,setInfo]=useState<{goals:Goal[];jobs:Job[];materials:Material[]}>({goals:[],jobs:[],materials:[]});
 const [goalId,setGoalId]=useState<string|null>(localStorage.getItem("chatGoal")||null);
 const [goals,setGoals]=useState<{id:string;name:string}[]>([]);
 const [jump,setJump]=useState("");
 const selectGoal=(g:string)=>{localStorage.setItem("chatGoal",g);setGoalId(g||null);setJump("")};
 const lib=useLibrary(goalId);
 const composer=useChatComposer(lib.id);
 const {text:draft,files,setText:setDraft}=composer;
 const [page,setPage]=useState<PageId>("chat");
 const [outcome,setOutcome]=useState("auto"),[attempts,setAttempts]=useState<PracticeRecord[]>([]);
 useEffect(()=>{setOutcome("auto")},[goalId]);
 useEffect(()=>{let live=true;setAttempts([]);if(goalId&&page==="chat")void practiceRecords(goalId).then(a=>{if(live)setAttempts(a)},e=>{if(live)setError(String(e))});return()=>{live=false}},[goalId,page,revision]);
 useEffect(()=>{const sync=()=>{void invoke("reminder_settings",{background:true}).catch(e=>console.warn("提醒同步失败",String(e)))};sync();const timer=setInterval(sync,15*60_000);window.addEventListener("focus",sync);return()=>{clearInterval(timer);window.removeEventListener("focus",sync)}},[revision,(["goals","jobs","resumes"] as string[]).includes(page)]);
 const records=page==="records",prepare=page==="goals"||page==="jobs"||page==="resumes",config=page==="config";
  const [rows, setRows] = useState<Run[]>([]),
    [partial, setPartial] = useState(""),
    [id, setId] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [profiles,setProfiles]=useState<ModelProfile[]>([]);
  const [selection,setSelection]=useState<{conversation:string;model:string}>();
  const [tuning,setTuning]=useState<{scope:string;options:InferenceOptions}>();
  const available=profiles.filter(p=>p.capabilitiesTestedAt);
  const chosen=selection?.conversation===lib.id?selection.model:rows.at(-1)?.modelId;
  const model=chosen?available.find(p=>p.id===chosen):available.find(p=>p.id===localStorage.getItem("model"))??available[0];
  const scope=JSON.stringify([lib.id,model?.id,model?.version]);
  const options=tuning?.scope===scope?tuning.options:{};
  useEffect(()=>{void listModels().then(p=>{setProfiles(p);}).catch(e=>setError(String(e)))},[config]);
  useEffect(()=>{let live=true;void invoke<typeof info>("preparation").then(d=>{if(live){setInfo(d);setGoals(d.goals);if(goalId&&!d.goals.some(g=>g.id===goalId)){localStorage.removeItem("chatGoal");setGoalId(null)}}}).catch(e=>setError(String(e)));return()=>{live=false}},[prepare,goalId,revision]);
  useEffect(()=>{let live=true;setActivePlan(undefined);if(goalId)void goalPlans(goalId).then(ps=>{if(live)setActivePlan(ps.find(p=>p.status==="active"))},e=>{if(live)setError(String(e))});return()=>{live=false}},[goalId,revision,page]);
  useEffect(()=>{let live=true;setRows([]);if(lib.id){void history(lib.id).then(r=>{if(live)setRows(r)},e=>{if(live)setError(String(e))})}return()=>{live=false}},[lib.id]);
  useEffect(()=>{if(!jump)return;const el=document.getElementById(jump);if(!el)return;el.scrollIntoView({block:"center"});el.classList.add("found-message");following.current=false;const t=setTimeout(()=>{el.classList.remove("found-message");setJump("")},1800);return()=>clearTimeout(t)},[jump,rows]);

  useEffect(()=>{let live=true;setCards([]);if(lib.id)void invoke<IntakeProposal[]>("intake_cards",{conversationId:lib.id}).then(c=>{if(live)setCards(c)},e=>{if(live)setError(String(e))});return()=>{live=false}},[lib.id,revision]);
  useEffect(()=>{following.current=true},[lib.id]);
  useEffect(()=>{const el=viewport.current;if(el&&following.current)el.scrollTop=el.scrollHeight},[rows,partial,busy,cards]);
  async function settle(card:IntakeProposal,confirm:boolean){
    if(saving||busy)return;
    setSaving(true);setError("");
    try{
      const saved=await invoke<IntakeProposal>("settle_card",{conversationId:lib.id,id:card.id,confirm});
      if(confirm&&saved.input.kind==="goal"&&saved.resultId){localStorage.setItem("chatGoal",saved.resultId);setGoalId(saved.resultId)}
      refreshData(n=>n+1);
    }catch(e){setError(String(e))}finally{setSaving(false)}
  }
  const currentGoal=info.goals.find(g=>g.id===goalId);
  const ready=preparationReadiness(currentGoal,info.jobs,info.materials);
  const next=!ready.goal?"你想准备哪个岗位的面试？":!ready.jd?"把目标岗位的公司、名称和 JD 发给我吧。":!ready.personal?"接下来可以发基础简历，或直接说一段校园、实习或工作经历。":!ready.budget?"你打算从哪天准备到哪天，每周能留出多少时间？":activePlan?"计划已启用。今天想先练哪项任务？":"资料已齐。要一起对照岗位和经历，找出最值得先补的差距吗？";
  const starterPrompts=!ready.goal
    ?["帮我梳理求职目标，我准备面后端开发岗位","我是应届生，想准备互联网产品运营校招"]
    :!ready.jd
      ?["我把目标岗位的 JD 贴给你，帮我拆解核心要求","先聊聊这类岗位通常会重点考察什么"]
      :!ready.personal
        ?["我先讲一段自己的项目经历，帮我提炼亮点","没有现成简历，先从我的实习和课程经历开始整理"]
        :activePlan
          ?["结合岗位要求和我的经历出一道面试题","帮我梳理今天待办任务的准备重点"]
          :["对照岗位 JD 和我的经历生成差距诊断","根据我的可用时间起草一份复习计划"];
  useEffect(()=>{
    if(focusChat&&lib.id===focusChat&&composer.ready&&page==="chat"){
      inputRef.current?.focus();setFocusChat("");
    }
  },[focusChat,lib.id,composer.ready,page]);
  async function chooseGoal(option:HTMLOptionElement){
    setGoalError("");
    if(option.dataset.action==="create"){
      setNewGoalRequested(true);setPage("goals");return;
    }
    if(option.dataset.action!=="chat"){selectGoal(option.value);return}
    setStartingChat(true);
    try{
      if(lib.id)await composer.flush();
      const cid=await command<string>("create",{goalId:null});
      if(goalId===null)await lib.refresh(cid);
      else{localStorage.setItem("selected-chat:onboarding",cid);selectGoal("")}
      setJump("");setOutcome("auto");setError("");setFocusChat(cid);setPage("chat");
    }catch(e){setGoalError(String(e))}finally{setStartingChat(false)}
  }
  const sending=useRef(false);
  async function send(recovery?:RecoveryAction) {
    if (sending.current || busy || startingChat || !composer.ready || !lib.chat || (!recovery && !draft.trim())) return;
    if(!model){setError(profiles.length?"请打开聊天框的模型选项，选择服务商和模型，首次使用时点击「验证并使用此模型」。":"请先在模型设置中添加模型，再发送这条消息。");return}
    sending.current=true;
    setBusy(true);
    setError("");
    setPartial("");
    let message=draft;
    let expected:ChatRequest["expectedOutcome"];
    if(recovery){
      const assessing=recovery.action==="assess";
      message=assessing?"继续评估这份作答":"请针对这份作答的评估出一道补练题";
      expected=assessing?{kind:"assessment",attemptId:recovery.attemptId}:null;
    }else if(outcome==="discussion")expected=null;
    else if(outcome==="plan"||outcome==="practice")expected={kind:outcome};
    else if(outcome.startsWith("attempt:"))expected={kind:"assessment",attemptId:outcome.slice(8)};
    setSentText(message.trim());
    let started = false;
    try {
      await composer.flush();
      await chat(message.trim(), {
        start: (run) => {
          started = true;
          setId(run);
        },
        delta: setPartial,
        tool: () => {},
      },false,model,options,lib.chat,recovery?[]:files,undefined,expected,recovery);
      if(outcome.startsWith("attempt:"))setOutcome("practice");
    } catch (e) {
      const items = await history(lib.id);

      if (!started || items.at(-1)?.status !== "cancelled") setError(String(e));
    } finally {
      try{if(started&&!recovery)await composer.reload();refreshData(n=>n+1);setRows(await history(lib.id));await lib.refresh(lib.id)}catch(e){setError(String(e))}
      setId(0);
      setPartial("");
      sending.current=false;setBusy(false);
    }
  }
  const systemPage = page==="config"||page==="data"||page==="reminders";
  return (
    <div className="workbench">
      <nav className="workbench-nav" aria-label="工作台">
        <div className="workbench-brand"><img src="./jobtarget-small.png" alt=""/><span>JobTarget<small>岗位导向的面试准备教练</small></span></div>
        {navGroups.map(group=><React.Fragment key={group.label}>
          <div className="nav-group-label" role="presentation">{group.label}</div>
          {group.items.map(([pid,title])=><button key={pid} disabled={generating||busy||startingChat} aria-current={page===pid?"page":undefined} onClick={()=>setPage(pid)}><NavIcon id={pid}/>{title}</button>)}
        </React.Fragment>)}
      </nav>
      <main className={page==="chat"?"chat-main":""}><header className="target-bar"><label>当前目标 <select aria-label="聊天目标" disabled={busy||generating||saving||startingChat} value={goalId??""} onChange={e=>void chooseGoal(e.currentTarget.selectedOptions[0])}><option value="">未绑定目标</option>{goals.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}
          <option data-action="create" value="action:new-goal">+ 新建目标</option>
          <option data-action="chat" value="action:new-goal-chat">+ 聊天梳理新目标</option>
        </select></label>
        {page==="chat"?<div className="coach-checklist" aria-label="准备信息状态">
        {([["目标",ready.goal],["岗位 JD",ready.jd],["本人经历",ready.personal],["时间预算",ready.budget]] as const).map(([label,checked])=><label key={label}><input type="checkbox" checked={checked} disabled/>{label}</label>)}
        <ReadinessHelp/></div>
        :!systemPage&&currentGoal&&<div className="page-header-meta">
          {activePlan?<span className="badge badge-success">计划运行中 · {activePlan.title}</span>:ready.missing.length?<span className="badge badge-warn">待补充：{ready.missing.join("、")}</span>:<span className="badge badge-accent">核心资料已备齐</span>}
        </div>}
      </header>
      {goalError&&<p role="alert">{goalError}</p>}
      <RestoreNotice/>
      {page==="history"&&<div className="page-shell"><HistoryPage goalId={goalId??""}/></div>}
      {page==="reminders"&&<div className="page-shell"><ReminderSettingsView/></div>}
      {page==="data"&&<div className="page-shell"><DataView goal={currentGoal}/></div>}
      {(page==="today"||page==="plan")&&<div className="page-shell"><Plans discuss={async(planId,taskId)=>{const cid=await command<string>("related",{goalId,planId,taskId});await lib.refresh(cid);setPage("chat")}} openPlan={()=>setPage("plan")} key={page+(goalId??"")} todayOnly={page==="today"} goal={currentGoal} missing={ready.missing} changed={()=>refreshData(n=>n+1)}/></div>}
      {page==="diagnosis"&&<div className="page-shell"><Diagnostics openPlan={()=>setPage("plan")} key={goalId??""} goal={currentGoal} materials={info.materials} missing={ready.missing} changed={()=>refreshData(n=>n+1)}/></div>}
      {page==="interviews"&&<div className="page-shell">{currentGoal?<InterviewsView key={goalId} goal={currentGoal} changed={()=>refreshData(n=>n+1)} openPlan={()=>setPage("plan")} discuss={async cidTarget=>{const cid=await command<string>("related",{goalId,subject:{kind:"interview",id:cidTarget}});await lib.refresh(cid);setPage("chat")}}/>:<section className="card stack"><h2>面试复盘</h2><p className="muted">请先在左上角选择准备目标，再记录真实面试中的问题、反馈与后续补练安排。</p></section>}</div>}
      {prepare&&<div className="page-shell"><Preparation newGoalRequested={newGoalRequested} clearNewGoalRequest={()=>setNewGoalRequested(false)} key={page+(goalId??"")} section={page} onSelect={selectGoal} initialGoal={goalId} onBusy={setGenerating} changed={()=>refreshData(n=>n+1)} openPlan={g=>{localStorage.setItem("chatGoal",g);setGoalId(g);setPage("plan")}} discuss={async(g,pid)=>{
        const cid=await command<string>("related",{goalId:g,subject:{kind:"project",id:pid}});
        if(goalId===g)await lib.refresh(cid);else{localStorage.setItem("selected-chat:"+g,cid);localStorage.setItem("chatGoal",g);setGoalId(g)}
        setPage("chat");
      }}/></div>}
      {records&&<div className="page-shell"><PracticeRecords key={goalId??""} goal={currentGoal} materials={info.materials.filter(m=>m.goalId===goalId)} changed={()=>refreshData(n=>n+1)} openPlan={()=>setPage("plan")}/></div>}
      {config&&<div className="page-shell"><ModelsView onConnected={ready=>{
        setProfiles(current=>[...current.filter(p=>p.id!==ready.id),ready]);
        setSelection({conversation:lib.id,model:ready.id});localStorage.setItem("model",ready.id);
        setTuning(undefined);setError("");setPage("chat");
      }}/></div>}
      {page==="chat"&&<div className="chat-layout"><LibraryPanel lib={lib} busy={busy||startingChat} goalId={goalId} onOpen={(cid,mid)=>{lib.select(cid);setJump("message-"+mid)}}/><div className="chat-column">
      {lib.error&&<p role="alert">{lib.error}</p>}<CurrentChatFind key={lib.id} viewport={viewport} onNavigate={()=>{following.current=false}}/><div className="transcript" aria-live="polite" ref={viewport} onScroll={e=>{const el=e.currentTarget;following.current=el.scrollHeight-el.clientHeight-el.scrollTop<60}}><div className="chat-history">
        {!rows.length && !busy && <div className="chat-empty">
          <div className="chat-empty-head">
            <img src="./jobtarget-small.png" alt=""/>
            <div>
              <div className="eyebrow">{currentGoal?`当前目标 · ${currentGoal.name}`:"欢迎使用 JobTarget"}</div>
              <h2>对照岗位找差距，把准备落到每天</h2>
            </div>
          </div>
          <p className="muted">{next}</p>
          <div className="chat-empty-prompts">
            {starterPrompts.map(prompt=><button key={prompt} type="button" className="prompt-chip" disabled={!composer.ready} onClick={()=>{setDraft(prompt);inputRef.current?.focus()}}>{prompt}</button>)}
          </div>
        </div>}
        {rows.map((r) => (
          <article key={r.id}>
            {r.messages.filter(m=>m.role==="user").map(m=><p key={m.id} id={"message-"+m.id} className="user">{m.text}</p>)}
            {!!r.attachments?.length&&<details className="turn-details"><summary>{r.attachments.length} 个已发送附件</summary>{r.attachments.map((f,i)=><p key={i}>{f.name} · {f.characters} 字</p>)}</details>}
            {(r.tools.length>0||r.usage)&&<details className="turn-details">
              <summary>{r.tools.length?`工具调用 · ${r.tools.length} 次`:"本轮详情"}</summary>
              {r.messages.map(m=><React.Fragment key={m.id}>
                {m.role==="tool"&&<div><strong>{m.toolName}</strong><pre>{m.text}</pre></div>}
                {m.usage?.compactionNote&&<p>{m.usage.compactionNote}</p>}
                {m.usage&&<small>输入 {m.usage.inputTokens??"未知"} · 输出 {m.usage.outputTokens??"未知"} tokens</small>}
              </React.Fragment>)}
            </details>}
            {r.messages.filter(m=>m.role==="assistant"&&m.text.trim()).map(m=><p key={m.id} id={"message-"+m.id}>{m.text}</p>)}
            {cards.filter(c=>c.runId===r.runId).map(c=><IntakeCard key={c.id} card={c} busy={saving||busy} settle={v=>void settle(c,v)}/>)}
            {r.practiceRecovery && <PracticeRecovery saved={r.practiceRecovery} disabled={busy||saving||startingChat||!composer.ready} onAction={a=>void send(a)}/>}
            {r.status !== "completed" && (
              <small>
                <span className={r.status==="failed"?"badge badge-danger":r.status==="running"?"badge badge-accent":"badge badge-warn"}>
                {
                  {
                    cancelled: "已停止",
                    failed: "请求失败",
                    interrupted: "运行中断",
                    running: "正在回复",
                  }[r.status]
                }
                </span>
              </small>
            )}
          </article>
        ))}
        {!busy&&cards.some(c=>c.status==="confirmed")&&cards.at(-1)?.status==="confirmed"&&cards.at(-1)?.runId===rows.at(-1)?.runId&&<p>{next}</p>}
        {goalId&&currentGoal&&<ChatDiagnosis key={lib.id} goal={currentGoal} materials={info.materials} rows={rows} busy={busy} changed={()=>refreshData(n=>n+1)}/>}
        {busy && <><p className="user">{sentText}</p><p>{partial || "正在回复…"}</p></>}
      </div></div>
      {(error||composer.error) && <p role="alert">{error||composer.error}{!model&&<button onClick={()=>setPage("config")}>模型设置</button>}</p>}
      {activePlan&&<ProgressComposer plan={activePlan} disabled={busy} onInsert={setDraft}/>}
      <footer className="composer">
        <textarea
          ref={inputRef} aria-label="消息" maxLength={20000} disabled={busy||!composer.ready}
          placeholder={rows.length ? "给教练发消息…" : ready.goal ? next : "把岗位要求和你的经历发给我，一起看看你已经具备什么、还要补什么，以及今天先准备哪一项。"}
          value={busy?"":draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey && !e.repeat && e.nativeEvent.keyCode!==229 &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <div className="chat-composer-actions">
          <ChatAttachments attachments={files} busy={busy||!composer.ready} onChange={composer.setFiles}/>
          <ChatModeControls value={outcome} attempts={attempts} disabled={busy||!goalId} onChange={setOutcome}/>
          <ChatModelControls key={lib.id} onProfiles={setProfiles} models={profiles} model={model} detail={rows.at(-1)} disabled={busy} options={options} onModel={mid=>{setSelection({conversation:lib.id,model:mid});localStorage.setItem("model",mid);setTuning(undefined)}} onOptions={value=>setTuning({scope,options:value})} onConfigure={()=>setPage("config")}/>
        {busy ? (
          <button className="stop-btn" disabled={!id} onClick={() => void invoke("cancel", { id })}>
            停止
          </button>
        ) : (
          <button className="send-btn" disabled={saving||startingChat||!composer.ready||!draft.trim()||!lib.chat} onClick={()=>void send()}>
            发送
          </button>
        )}
        </div>
      </footer></div></div>}
    </main></div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
void invoke<string>("smoke_mode").then(async (mode) => {
  if (!mode) return;
  try {
    let deltas = 0,
      tools = 0,
      current = 0;
    for(let i=0;i<150&&!document.querySelector("nav.workbench-nav");i++)await new Promise(r=>setTimeout(r,20));
    const prior = mode==="reopen"?await history():[];
    if(mode.startsWith("practice-recovery-"))await (await import("./practice-recovery-smoke")).practiceRecoverySmoke(mode);
    else if(mode==="pi-image")await (await import("./pi-image-smoke")).checkImage();
    else if(mode==="goal-navigation")await (await import("./goal-navigation-smoke")).goalNavigationSmoke();
    else if(mode==="stream-crash"){
      await chat("请先查本机练习再继续",{start(){},delta(){},tool(){}},true);
      throw Error("中断测试在进程终止前意外结束");
    }else if(mode==="stream-reload"){
      if(!sessionStorage.getItem("recovery-reloaded")){
        const timer=window.setInterval(async()=>{
          const run=(await history()).at(-1);
          if(run?.status==="running"&&run.answer==="正在整理先前的练习"){
            clearInterval(timer);sessionStorage.setItem("recovery-reloaded","1");location.reload();
          }
        },100);
        await chat("请先查本机练习再继续",{start(){},delta(){},tool(){}},true);
        throw Error("页面重载前流式请求意外结束");
      }
      const runs=await history();
      if(runs.length!==1||runs[0].status!=="interrupted"||runs[0].tools.length!==1||runs[0].answer!=="正在整理先前的练习")throw Error("窗口重载未恢复运行");
      const nextId=await invoke<number>("begin",{message:"继续之前的练习"});
      await invoke("finish",{id:nextId,status:"completed",answer:"继续"});
    }else if(mode==="stream-crash-reopen"){
      const rows=await history(),last=rows.at(-1);
      if(rows.length!==1||last?.status!=="interrupted"||last.tools.length!==1||last.answer!=="正在整理先前的练习")throw Error("重开后未读回中断标记、已保存的分片和唯一工具回执");
    }else if(mode==="practice-flow"){await (await import("./practice-flow-smoke")).practiceFlow()}else if(mode==="reminder-status"){
      const b=[...document.querySelectorAll("button")].find(b=>b.textContent==="复习提醒");
      if(!b)throw Error("缺少提醒入口");b.click();
      for(let i=0;i<180&&!document.querySelector('input[aria-label="启用系统提醒"]');i++)await new Promise(r=>setTimeout(r,100));
      const toggle=document.querySelector<HTMLInputElement>('input[aria-label="启用系统提醒"]');
      if(!toggle||toggle.checked)throw Error("首次开启提醒设置异常");
      const result=await window.workspace.getReminders();
      if(result.error||result.permission===null||result.settings.enabled||result.scheduled!==0)throw Error("系统提醒只读验收失败："+JSON.stringify(result));
      console.info("系统通知权限",result.permission);
    }else if(mode.startsWith("data-")){
      if(mode==="data-files"&&sessionStorage.getItem("restore-result")){const result=JSON.parse(sessionStorage.getItem("restore-result")!);if(!result.safetyBackup?.includes("safety-backups"))throw Error("缺少恢复前安全备份")}
      else await (await import("./data-smoke")).dataSmoke(mode);
    }else if(mode==="memory"||mode==="memory-reopen"){await (await import("./memory-smoke")).memorySmoke(mode==="memory-reopen")}else if(mode==="project"||mode==="project-reopen"){await (await import("./project-smoke")).projectSmoke(mode==="project-reopen")}else if(mode==="coach"||mode==="coach-reopen"){await (await import("./coach-smoke")).coachSmoke(mode==="coach-reopen")}else if(mode==="preparation"){
 const {default:encoded}=await import("./preparation-fixture.json");
 const {importMaterial}=await import("./ui/material-import");
 const pdf=new File([Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))],"resume.pdf");
 const imported=await importMaterial(pdf);
 if(!imported.text.includes("Campus event organizer"))throw Error("PDF 提取失败");
 const save=(action:string,input:unknown)=>invoke<string>("save_preparation",{action,input,operationId:crypto.randomUUID()});
 const goalId=await save("createGoal",{name:"运营校招",description:"内容运营",calendar:null,timezone:"Asia/Shanghai"});
 await save("saveMaterial",{goalId,materialId:null,expectedVersion:0,title:"校园经历",kind:"resume",content:imported.text,source:"resume.pdf",originalFile:imported.originalFile});
 await save("saveJob",{goalId,jobId:null,expectedVersion:0,company:"示例",title:"内容运营",jd:{materialId:null,expectedVersion:0,content:"增长分析",source:"录入"}});
 const snapshot=await invoke<{goals:{id:string}[];materials:{originalFile?:{byteLength:number}}[];jobs:{goalId:string}[]}>("preparation");
 if(snapshot.goals[0]?.id!==goalId||snapshot.jobs[0]?.goalId!==goalId||!snapshot.materials.some(m=>m.originalFile?.byteLength===pdf.size))throw Error("资料读回不一致");
 }else if(mode.startsWith("preset-")){
      await (await import("./settings-smoke")).checkNewPreset(mode.slice(7));
    }else if(mode.startsWith("protocol-")){
      const proto=mode.slice("protocol-".length);
      const fixture=(await listModels()).find(p=>p.protocol===proto&&p.model==="default");
      if(!fixture)throw Error("缺少本机验收连接");
      await window.workspace.saveModel({id:fixture.id,expectedVersion:fixture.version,name:fixture.name,model:"default",models:["default"," variant "],modelCapabilities:{variant:{efforts:["high"],fast:true}},apiKey:null,protocol:fixture.protocol,baseURL:fixture.baseURL},crypto.randomUUID());
      const selected=(await listModels()).find(p=>p.connectionId===fixture.id&&p.model==="variant");
      if(!selected?.hasKey)throw Error("新增模型未复用已保存的连接密钥");
      if(!selected)throw Error("找不到新增的模型");
      await (await import("./settings-smoke")).checkModelSettings(selected);
      const row=(await history()).at(-1)!;
      tools=row.tools.length;
      if(row.modelId!==selected.id||tools!==2||row.status!=="completed"||!row.answer.includes("JT-"+row.id))throw Error("两轮工具续接或模型绑定失败");
    } else if (mode === "reopen") {
      if (
        prior.length !== 2 ||
        prior[0].status !== "completed" ||
        prior[0].tools.length !== 1 ||
        !prior[0].answer.includes(JSON.parse(prior[0].tools[0]).receipt) ||
        prior[1].status !== "cancelled" ||
        !prior[1].answer
      )
        throw Error("重开读回不匹配");
    } else if (mode === "fixture") {
      const hooks = {
        start: (id: number) => {
          current = id;
        },
        delta: () => {
          deltas++;
        },
        tool: () => {
          tools++;
        },
      };
      const id = await chat(
        "请使用工具查询本地练习概况，再输出工具实际返回的回执编号。",
        hooks,
        true,
      );
      const first = (await history()).at(-1)!;
      if (
        !deltas ||
        tools !== 1 ||
        first.status !== "completed" ||
        !first.answer.includes("JT-" + id)
      )
        throw Error("工具回执或最终回复不匹配");
      let stopping: Promise<unknown> | undefined;
      try {
        await chat("取消测试", {
          ...hooks,
          delta: () => {
            stopping ??= invoke("cancel", { id: current });
          },
        });
      } catch {}
      await stopping;
      const last = (await history()).at(-1)!;
      if (
        !stopping ||
        last.status !== "cancelled" ||
        last.tools.length ||
        !last.answer
      )
        throw Error("取消未生效");
    } else {
      throw Error("未知冒烟模式");
    }
    await invoke("smoke_done", {
      result: {
        ok: true,
        mode,
        deltas,
        tools,
        records: mode.startsWith("data-legacy")?undefined:(await history()).length,
      },
    });
  } catch (e) {
    await invoke("smoke_done", {
      result: { ok: false, mode, error: String(e).slice(0, 250) },
    });
  }
});
