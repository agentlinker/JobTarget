import type { ConversationDetail } from './conversations.ts';

export interface ConversationUpdates { fromRunId: string; detail: ConversationDetail }

export function mergeConversationUpdates(previous: ConversationDetail, update: ConversationUpdates): ConversationDetail {
  if (previous.conversation.id !== update.detail.conversation.id) throw new Error('增量不属于当前会话');
  const boundary = previous.runs.findIndex(run => run.id === update.fromRunId);
  if (boundary < 0 || update.detail.runs[0]?.id !== update.fromRunId) throw new Error('会话增量边界不匹配');
  const prefix = previous.runs.slice(0, boundary), ids = new Set(prefix.map(run => run.id));
  return { ...update.detail, runs: [...prefix, ...update.detail.runs],
    messages: [...previous.messages.filter(message => ids.has(message.runId)), ...update.detail.messages] };
}
