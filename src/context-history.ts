import type {ConversationSummary} from "./core/conversation-memory";
import type {ChatMessage,ChatRun,Conversation} from "./core/conversations";
export interface ContextDetail{
  uniqueAttemptId?:string;conversation:Pick<Conversation,"id"|"goalId">; messages:ChatMessage[]; runs:Pick<ChatRun,"id"|"modelId"|"modelVersion"|"status">[]; summary?:ConversationSummary;
}
export function uncoveredHistory(detail: ContextDetail, summary = detail.summary) {
  const boundary = summary ? detail.runs.findIndex(run => run.id === summary.throughRunId) : -1;
  const ids = new Set(detail.runs.slice(boundary + 1).filter(run => run.status !== 'running').map(run => run.id));
  return detail.messages.filter(message => ids.has(message.runId) && message.role !== 'tool' && message.text);
}

type Excerpt = Pick<ChatMessage, 'id' | 'role' | 'text' | 'runId'> & { truncated?: boolean };
export function historySection(summary: Pick<ConversationSummary, 'summary' | 'openQuestions' | 'sources'> | undefined, messages: Excerpt[], omitted = 0): string {
  const memory = summary && { summary: summary.summary, openQuestions: summary.openQuestions, sources: summary.sources };
  const history = messages.map(({ id, runId, role, text, truncated }) => ({ id, runId, role, text, truncated }));
  return `\n会话摘要（辅助记忆，保留原文，以最新业务记录和用户更正为准）：${JSON.stringify(memory ?? null)}\n未进入近期摘录的消息数：${omitted}。如有遗漏，查询会话原文。\n历史摘录：${JSON.stringify(history)}`;
}

// Keep the bounded historical excerpt for profiles with no configured window.
export function boundedHistory(detail: ContextDetail): string {
  const pending = uncoveredHistory(detail);
  const onboarding = detail.conversation.goalId === null;
  const history: Excerpt[] = [];
  let remaining = onboarding ? 80_000 : 40_000;
  for (const message of pending.slice(onboarding ? -20 : -30).reverse()) {
    if (remaining <= 0) break;
    const text = message.text.slice(-Math.min(onboarding ? 4000 : 8000, remaining));
    remaining -= text.length;
    history.unshift({ id: message.id, runId: message.runId, role: message.role, text, truncated: text.length < message.text.length });
  }
  return historySection(detail.summary, history, pending.length - history.length);
}
