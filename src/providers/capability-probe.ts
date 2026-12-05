import { ModelOutputError } from './error-guidance.ts';

import type { ModelProfile } from '../core/model-settings.ts';
import { streamTurn } from './turn.ts';
import type { ToolSpec, TurnMessage } from './types.ts';

const tool: ToolSpec = { name: 'capability_probe', description: 'Return a proof string. Call with value ping, then repeat the returned proof exactly.',
  parameters: { type: 'object', properties: { value: { type: 'string', enum: ['ping'] } }, required: ['value'], additionalProperties: false } };

export async function probeCapabilities(profile: ModelProfile, apiKey: string, requestFetch: typeof fetch = fetch, cancelSignal?: AbortSignal): Promise<void> {
  const timeout = AbortSignal.timeout(60_000);
  const signal = cancelSignal ? AbortSignal.any([cancelSignal, timeout]) : timeout;
  const messages: TurnMessage[] = [{ role: 'user', text: 'Call capability_probe with value ping. After the tool result, reply with its proof exactly.' }];
  let streamed = '';
  const options = { profile, apiKey, system: 'This is a synthetic connection test. Follow the user instructions.',
    signal, maxOutputTokens: 2048, onText: (text: string) => { streamed += text; } };
  const first = await streamTurn({ ...options, messages, tools: [tool], toolChoice: 'required' }, requestFetch);
  const call = first.calls[0];
  if (first.calls.length !== 1 || call?.name !== tool.name) throw new ModelOutputError('tool', '未返回预期工具调用');
  const args: unknown = JSON.parse(call.arguments);
  if (!args || typeof args !== 'object' || Object.keys(args).length !== 1 || !('value' in args) || args.value !== 'ping') throw new ModelOutputError('tool', '工具参数不符合要求');
  const proof = `proof-${crypto.randomUUID()}`;
  streamed = '';
  const second = await streamTurn({ ...options, tools: [tool], toolChoice: 'none', messages: [...messages, { role: 'assistant', turn: first },
    { role: 'tool', callId: call.id, result: JSON.stringify({ proof }) }] }, requestFetch);
  if (second.calls.length || !second.text.includes(proof) || !streamed.includes(proof)) throw new ModelOutputError('stream', '未通过流式工具结果回传验证');
}
