import { useState } from 'react';
import type { Interview } from '../core/interviews.ts';
import type { Goal,Plan } from "../core/models";
import { interviewSchema } from "../core/interviews";
import { planWrite,goalPlans } from "../planning";
import { interviewDraft,interviewHistory } from "../interview-workspace";
import {useEffect} from "react";
import { InterviewEditor } from './InterviewEditor.tsx';
import { InterviewFollowup } from './InterviewFollowup.tsx';
export function InterviewQuestions({ interview }: { interview: Interview }) {
  return <>{interview.questions.map(question => <article className="attempt" key={question.id}><h3>{question.question}</h3>
    <p>能力主题：{question.topicId}</p><p className="preserve">当时回答（本人回忆）：{question.answer || '未记录'}</p>
    <p className="preserve">面试官反馈：{question.feedback || '未记录'}</p><p>反馈来源：{question.feedbackSource || '无'}</p>
    <p className="preserve">个人推断（非真实反馈）：{question.inference || '未记录'}</p></article>)}</>;
}
export function InterviewsView({goal,changed,openPlan,discuss}:{goal:Goal;changed:()=>void;openPlan:()=>void;discuss:(id:string)=>Promise<void>}) {
  const [versions,setVersions]=useState<Interview[]>([]),[plans,setPlans]=useState<Plan[]>([]),[error,setError]=useState(""),[busy,setBusy]=useState(false),[revision,refresh]=useState(0);
  useEffect(()=>{let live=true;void Promise.all([interviewHistory(goal.id),goalPlans(goal.id)]).then(([h,p])=>{if(live){setVersions(h);setPlans(p)}},e=>{if(live)setError(String(e))});return()=>{live=false}},[goal.id,goal.version,revision]);
  const active=plans.find(p=>p.status==="active");
  const run=async(fn:()=>Promise<unknown>)=>{setBusy(true);setError("");try{await fn();refresh(n=>n+1);changed();return true}catch(e){setError(String(e));return false}finally{setBusy(false)}};

  const [editing, setEditing] = useState<Interview | 'new' | null>(null);
  const latest = versions.filter(item => !versions.some(other => other.id === item.id && other.version > item.version));
  const topics = [...new Set(plans.flatMap(plan => plan.tasks.map(task => task.topicId)))];
  if (editing) return <>{error&&<p role="alert">{error}</p>}<InterviewEditor goalId={goal.id} interview={editing === 'new' ? undefined : editing} topics={topics} busy={busy}
    onSave={input => run(() => planWrite("saveInterview",interviewSchema.parse(input)))} onCancel={() => setEditing(null)} /></>;
  return <div className="stack">
    <header className="page-header">
      <div>
        <div className="eyebrow">实战闭环</div>
        <h2>面试复盘</h2>
        <p className="muted">区分本人回忆、真实反馈来源与个人推断，并利用计划剩余容量安排面后补强。</p>
      </div>
      <button className="primary" onClick={() => setEditing('new')}>记录面试</button>
    </header>
    {error&&<p role="alert">{error}</p>}
    {!latest.length && <section className="card stack"><h3>尚未记录面试复盘</h3><p className="muted">补强提案保留原任务排期，使用剩余时间；生成后到计划页检查并确认启用。相同能力主题沿用已有名称，避免重复拆项。</p></section>}
    {latest.map(interview => <section className="card stack" key={interview.id}>
      <div className="section-heading">
        <h2>{interview.title} · {interview.date} · v{interview.version}</h2>
        <div className="button-row">
          <button disabled={busy} onClick={() => run(()=>discuss(interview.id))}>与教练讨论此复盘</button>
          <button disabled={busy} onClick={() => setEditing(interview)}>修订复盘</button>
        </div>
      </div>
      <InterviewQuestions interview={interview} />
      {active ? interview.questions.map(question => <section key={question.id}><h3>后续准备：{question.question}</h3>
        <InterviewFollowup interview={interview} questionId={question.id} plan={active!} busy={busy} onPropose={input => run(async () => {
          await planWrite("savePlanDraft",await interviewDraft(goal.id,input));openPlan();
        })} /></section>) : <p className="muted">先启用一个准备计划，再按剩余时间安排后续任务。</p>}
      {interview.version > 1 && <details><summary>复盘历史版本</summary>{versions.filter(item => item.id === interview.id && item.version < interview.version).map(item =>
        <section key={item.version}><h3>{item.title} · v{item.version} · {item.changeReason}</h3><InterviewQuestions interview={item} /></section>)}</details>}
    </section>)}
  </div>;
}
