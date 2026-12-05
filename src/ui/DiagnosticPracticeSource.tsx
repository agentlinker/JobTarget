import { diagnosticTaskSource } from '../core/diagnostic-source.ts';
import type { Diagnostic } from '../core/diagnostics.ts';
export function DiagnosticPracticeSource({ taskId, diagnostics, onUseQuestion }: { taskId: string; diagnostics: Diagnostic[]; onUseQuestion: (question: string) => void }) {
  const source = diagnosticTaskSource(taskId, diagnostics);
  if (!source) return null;
  return <section className="notice"><strong>初始诊断 v{source.diagnostic.version} · {source.item.requirement}</strong>
    <p>{source.item.question}</p><button type="button" onClick={() => onUseQuestion(source.item.question)}>使用诊断题作答</button>
    <p className="muted">先独立回答，再请求评估。自述熟悉不会代替这次作答。</p></section>;
}
