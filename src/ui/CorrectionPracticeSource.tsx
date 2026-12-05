import { useState } from 'react';
import { correctionTaskSource } from '../core/correction-source.ts';
import type { Correction } from '../core/corrections.ts';
export function CorrectionPracticeSource({ taskId, corrections, onUseQuestion, onHint }: { taskId: string; corrections: Correction[];
  onUseQuestion: (question: string) => void; onHint: () => void }) {
  const [revealed, setRevealed] = useState(false);
  const source = correctionTaskSource(taskId, corrections);
  if (!source) return null;
  return <section className="notice"><strong>变式复测 · 工作单 v{source.revision} · 评估 v{source.assessmentRevision}</strong>
    <p>{source.nextQuestion}</p><p>条件变化：{source.changedConditions}</p>
    <button type="button" onClick={() => onUseQuestion(source.nextQuestion)}>使用变式题作答</button>
    <p className="muted">先独立回答。查看之前的回答要点会勾选“使用提示”，保存时请如实记录。</p>
    <button type="button" onClick={() => { setRevealed(true); onHint(); }}>查看纠错笔记并标记使用提示</button>
    {revealed && <div><p className="preserve">{source.knowledge}</p><p className="preserve">{source.tradeoffs}</p>{source.sources.map((item, index) => <blockquote key={index}>{item.quote}</blockquote>)}</div>}
  </section>;
}
