import type { ChatRequest } from './conversations.ts';

// Conservative recognition adds a completion check, never write authorization.
export function requestedOutcome(text: string, attemptId?: string): ChatRequest['expectedOutcome'] {
  if (/(?:不要|不需要|不必|别)(?:实际|真的|真正)?(?:生成|保存|创建|写入|制定|调整|重排|评估)/.test(text)) return undefined;
  if (/^(?:请|帮我|请帮我|麻烦)?(?:根据[^\n]{1,200})?(?:生成|制定|创建|保存|重排|调整|更新|安排)[^\n]{0,200}(?:计划|排期|草稿)/.test(text.trim())) return { kind: 'plan' };
  if (attemptId && /^(?:请|帮我|请帮我)?(?:评估|评价|点评)[^\n]{0,100}(?:作答|回答)[。！？?！\s]*$/.test(text.trim())) return { kind: 'assessment', attemptId };
  return undefined;
}
