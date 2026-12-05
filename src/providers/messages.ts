import type { AssistantMessage, Message } from '@earendil-works/pi-ai';
import { normalizeContext } from '@earendil-works/pi-ai/utils/transcript';
import { catalogModel } from './catalog.ts';
import type { TurnRequest } from './types.ts';

export function piApi(request: TurnRequest) {
  return request.profile.protocol === 'openai-chat' ? 'openai-completions' : request.profile.protocol;
}

export function piContext(request: TurnRequest) {
  const names = new Map<string, {id:string; name:string}>();
  const messages: Message[] = request.messages.map(message => {
    if (message.role === 'user') return { role: 'user', content: message.images?.length
      ? [{ type: 'text', text: message.text }, ...message.images] : message.text, timestamp: 0 };
    if (message.role === 'previous-assistant') return {
      role: 'assistant', api: piApi(request), provider: catalogModel(request.profile)?.provider ?? request.profile.connectionId ?? request.profile.id,
      model: request.profile.model, timestamp: 0, content: [{ type: 'text', text: message.text }],
      stopReason: 'stop', usage: {input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},
    } satisfies AssistantMessage;
    if (message.role === 'assistant') {
      if (message.turn.native.protocol !== request.profile.protocol) throw Error('不可在工具往返中切换协议');
      for (const block of message.turn.native.message.content) {
        if(block.type==='toolCall')names.set(request.profile.protocol==='openai-responses'?block.id.split('|')[0]:block.id, block);
      }
      return message.turn.native.message;
    }
    const call = names.get(message.callId);
    if (!call) throw Error('找不到对应的工具调用');
    return { role: 'toolResult', toolCallId: call.id, toolName: call.name, isError: false,
      content: [{type:'text', text:message.result}], timestamp:0 };
  });
  return normalizeContext({systemPrompt: request.profile.protocol === 'openai-responses' ? undefined : request.system, tools: request.tools, messages});
}

export function inputBytes(request: TurnRequest): number {
  // Count prompt material only. Timestamps, diagnostics and usage never enter the next prompt.
  const messages = request.messages.map(m => m.role === 'assistant' ? m.turn.native.message.content : m.role==='user' && m.images?.length
    ? {role:m.role,text:m.text,images:m.images.map(()=> ' '.repeat(4096))} : m);
  return new TextEncoder().encode(JSON.stringify({system:request.system,tools:request.tools,messages})).length;
}
