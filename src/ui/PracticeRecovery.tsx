import type {RecoveryAction, Run} from "../agent";

export function PracticeRecovery({saved, disabled, onAction}:{
  saved:NonNullable<Run["practiceRecovery"]>; disabled:boolean; onAction:(action:RecoveryAction)=>void;
}) {
  const feedback=saved.assessment;
  const act=()=>onAction({attemptId:saved.attemptId,action:feedback?"practice":"assess"});
  return <section className="intake-card" aria-label="作答恢复">
    {feedback ? <>
      <div className="section-heading">
        <strong>已保存的评估</strong>
        <span className="badge badge-success">评估已落库</span>
      </div>
      <p className="preserve">{feedback.feedback}</p>
      <p className="muted">原答依据：{feedback.evidence}</p>
      {feedback.gaps.length>0 && <p>建议补练：{feedback.gaps.join("、")}</p>}
    </> : <p>原答已保存，可以接着评估。</p>}
    <div className="button-row">
      <button className="primary" disabled={disabled} onClick={act}>{feedback?"继续补练":"继续评估这份作答"}</button>
    </div>
  </section>;
}
