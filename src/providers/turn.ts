import { retryRequest } from './request-retry.ts';
import { validateInference } from '../core/inference.ts';
import { ModelOutputError } from './error-guidance.ts';
import type { ModelTurn, TurnRequest } from './types.ts';
import { piTurn } from './streams.ts';

export async function streamTurn(request: TurnRequest, requestFetch: typeof fetch = fetch): Promise<ModelTurn> {
  validateInference(request.profile, request.inference);
  if (request.profile.protocol === 'anthropic-messages' && request.inference?.effort && request.toolChoice === 'required') throw Error('启用思考时不能强制 Anthropic 调用工具');
  if (!Number.isInteger(request.maxOutputTokens) || request.maxOutputTokens < 1 || request.maxOutputTokens > 16384) throw new Error('输出预算无效');
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(request.profile.runtime?.timeoutMs ?? 60_000)]);
  signal.throwIfAborted();
  let characters = 0;
  const bounded = { ...request, signal, onText: (text: string) => {
    characters += text.length;
    if (characters > 200_000) throw new ModelOutputError('limit', '模型输出超过长度限制');
    request.onText(text);
  } };
  let turn: ModelTurn;
  try { turn = await retryRequest(()=>piTurn(bounded, requestFetch), request.profile.runtime?.retryPolicy, signal, ()=>characters>0); }
  catch (error) { signal.throwIfAborted(); throw error; }
  signal.throwIfAborted();
  validateCalls(turn, request);
  return turn;
}

function validateCalls(turn: ModelTurn, request: TurnRequest): void {
  if (JSON.stringify(turn).length > 500_000 || turn.calls.length > 16) throw new ModelOutputError('limit', '模型输出超过长度限制');
  if (request.toolChoice === 'none' && turn.calls.length) throw new ModelOutputError('tool', '本轮不允许调用工具');
  const ids = new Set<string>();
  for (const call of turn.calls) {
    if (!call.id || ids.has(call.id) || !request.tools.some(tool => tool.name === call.name)) throw new ModelOutputError('tool', '工具调用标识或名称无效');
    ids.add(call.id);
    let args: unknown;
    try { args = JSON.parse(call.arguments); }
    catch { throw new ModelOutputError('tool', '工具参数不是有效 JSON'); }
    if (!args || typeof args !== 'object' || Array.isArray(args)) throw new ModelOutputError('tool', '工具参数必须是对象');
  }
  if (!turn.calls.length && !turn.text.trim()) throw new ModelOutputError('stream', '模型未返回文本或工具调用');
}
