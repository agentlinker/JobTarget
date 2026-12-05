import type { TurnRequest } from './providers/types.ts';
import type {ModelTurn} from './providers/types';
type TurnCaller=(r:TurnRequest)=>Promise<ModelTurn>;

export async function generateConversationTitle(call: TurnCaller, context: Pick<TurnRequest, 'profile' | 'apiKey' | 'signal'>, text: string) {
  const excerpt = text.trim().slice(0, 600);
  try {
    const result = await call({ ...context, signal: AbortSignal.any([context.signal, AbortSignal.timeout(8000)]),
      system: '根据用户提供的面试准备话题生成一个简短的会话标题。仅输出标题，最多 24 字，不含解释、引号或换行。',
      messages: [{ role: 'user', text: excerpt }], tools: [], toolChoice: 'none', maxOutputTokens: 96, onText() {} });
    const title = result.text.trim();
    if (title && !title.includes('\n') && title.length <= 48) return title;
  } catch { /* A naming failure must not discard a completed coaching turn. */ }
  return Array.from(excerpt.replace(/\s+/g, ' ')).slice(0, 24).join('');
}
