import {useState} from "react";
import type {Snapshot} from "../core/api";
import type {Plan,AttemptInput} from "../core/models";
import {attemptBelongsToPlan} from "../core/progress";
import type {StudyGuideRevisionInput} from "../core/study-guides";
import {StudyGuideView} from "./StudyGuideView";
import {ProjectPracticeSource} from "./ProjectPracticeSource";
import {CorrectionPracticeSource} from "./CorrectionPracticeSource";
import {DiagnosticPracticeSource} from "./DiagnosticPracticeSource";
type Sources=Pick<Snapshot,"attempts"|"diagnostics"|"projects"|"projectBriefs"|"corrections"|"materials"|"studyGuides">;
export function TaskPractice({plan,data,busy,onSave,onReviseGuide}:{plan:Plan;data:Sources;busy:boolean;onSave:(v:AttemptInput)=>Promise<boolean>;onReviseGuide:(v:StudyGuideRevisionInput)=>Promise<boolean>}){
  const [guideId, setGuideId] = useState<string | undefined>();
  const [taskId, setTaskId] = useState(plan.tasks[0]?.id ?? '');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [hinted, setHinted] = useState(false);
  const [variant, setVariant] = useState(false);
  const useQuestion = (value: string, isVariant = false) => {
    if (value !== question) setAnswer('');
    setQuestion(value); setVariant(isVariant); setGuideId(undefined);
  };
  const selectedTask = plan.tasks.find(task => task.id === taskId);
  const attempts = data.attempts.filter(item => attemptBelongsToPlan(item, plan.id) && item.taskId === taskId);
  return <div className="stack"><div className="eyebrow">用输出检验理解</div><h2>先独立回答，再看哪里需要补强</h2>
    <p className="muted">记录你真实的回答。保存练习不代表通过能力验证。</p>
    <label>关联任务<select aria-label="练习关联任务" value={taskId} onChange={e => { setTaskId(e.target.value); setQuestion(''); setAnswer(''); setHinted(false); setVariant(false); setGuideId(undefined); }}>{plan.tasks.map(task =>
      <option key={task.id} value={task.id}>{task.title}</option>)}</select></label>
    <StudyGuideView planVersion={plan.version} busy={busy} onRevise={onReviseGuide} key={`guide:${taskId}`} guides={data.studyGuides.filter(item => item.planId === plan.id && item.taskId === taskId)} materials={data.materials.filter(item => item.goalId === plan.goalId)} attempts={attempts}
      onQuestion={(value, id) => { useQuestion(value); setGuideId(id); }} onHint={() => setHinted(true)} />
    <CorrectionPracticeSource key={taskId} taskId={taskId} corrections={data.corrections.filter(item => item.goalId === plan.goalId)} onUseQuestion={value => useQuestion(value, true)} onHint={() => setHinted(true)} />
    <DiagnosticPracticeSource taskId={taskId} diagnostics={data.diagnostics} onUseQuestion={useQuestion} />
    {selectedTask && <ProjectPracticeSource task={selectedTask} data={data} onUseQuestion={useQuestion} />}
    <form className="card form" onSubmit={e => { e.preventDefault();
    void onSave({ planId: plan.id, taskId, question, answer, hinted, variant, ...(guideId ? { guideId } : {}) }).then(saved => { if (saved) setAnswer(''); }); }}>
    <label>练习问题<textarea aria-label="练习问题" required value={question} onChange={e => { setQuestion(e.target.value); setGuideId(undefined); }} placeholder="例如：为什么使用这个方案？约束变化后会如何选择？" /></label>
    <label>我的回答<textarea aria-label="我的回答" required value={answer} onChange={e => setAnswer(e.target.value)} placeholder="不看资料，先用自己的话解释" /></label>
    <label className="check"><input type="checkbox" checked={hinted} onChange={e => setHinted(e.target.checked)} />作答时查看了提示或资料（如实自报）</label>
    <label className="check"><input type="checkbox" checked={variant} onChange={e => setVariant(e.target.checked)} />这是变式或新场景问题（如实自报）</label>
    <button className="primary" disabled={busy}>保存这次作答</button></form>
  </div>;
}
