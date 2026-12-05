import type { ModelProtocol } from '../src/core/model-settings.ts';

export function streamFixture(protocol: ModelProtocol, text?: string): Response {
  const events = protocol === 'openai-chat' ? chat(text) : protocol === 'openai-responses' ? responses(text) : anthropic(text);
  const body = events.map(event => `event: ${'type' in event ? event.type : 'message'}\ndata: ${JSON.stringify(event)}\n\n`).join('');
  return new Response(body + (protocol === 'openai-chat' ? 'data: [DONE]\n\n' : ''), { headers: { 'content-type': 'text/event-stream' } });
}

function chat(text?: string) {
  const base = { id: 'completion', object: 'chat.completion.chunk', created: 1, model: 'fixture' };
  const deltas = text ? [{ role: 'assistant', content: text.slice(0, 2) }, { content: text.slice(2) }]
    : [{ role: 'assistant', tool_calls: [{ index: 0, id: 'call-1', type: 'function', function: { name: 'capability_probe', arguments: '{"value":' } }] },
      { tool_calls: [{ index: 0, function: { arguments: '"ping"}' } }] }];
  return [...deltas.map(delta => ({ ...base, choices: [{ index: 0, delta, finish_reason: null }] })),
    { ...base, choices: [{ index: 0, delta: {}, finish_reason: text ? 'stop' : 'tool_calls' }], usage: { prompt_tokens: 3, completion_tokens: 5, total_tokens: 8 } }];
}

function responses(text?: string) {
  const item = text ? { type: 'message', id: 'msg-1', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text, annotations: [] }] }
    : { type: 'function_call', id: 'fc-1', call_id: 'call-1', name: 'capability_probe', arguments: '{"value":"ping"}', status: 'completed' };
  const reasoning = { type: 'reasoning', id: 'reason-1', summary: [], encrypted_content: 'opaque-reasoning' };
  const base = { id: 'response-1', object: 'response', model: 'fixture', status: 'in_progress', output: [], usage: null };
  const deltas = text ? [{ type: 'response.output_text.delta', item_id: item.id, output_index: 0, content_index: 0, delta: text }]
    : [{ type: 'response.function_call_arguments.delta', item_id: item.id, output_index: 0, delta: '{"value":' },
      { type: 'response.function_call_arguments.delta', item_id: item.id, output_index: 0, delta: '"ping"}' }];
  return [{ type: 'response.created', response: base },
    { type: 'response.output_item.added', output_index: 0, item: { ...item, ...(text ? { content: [] } : { arguments: '' }) } },
    ...(text ? [{ type: 'response.content_part.added', item_id: item.id, output_index: 0, content_index: 0, part: { type: 'output_text', text: '', annotations: [] } }] : []),
    ...deltas, { type: 'response.output_item.done', output_index: 0, item },
    { type: 'response.completed', response: { ...base, status: 'completed', output: text ? [item] : [reasoning, item], usage: { input_tokens: 3, output_tokens: 5, total_tokens: 8 } } }];
}

function anthropic(text?: string) {
  const start = { type: 'message_start', message: { id: 'message-1', type: 'message', role: 'assistant', model: 'fixture', content: [],
    stop_reason: null, stop_sequence: null, usage: { input_tokens: 3, cache_creation_input_tokens: 11, cache_read_input_tokens: 29, output_tokens: 0 } } };
  const blocks = text ? [
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }, { type: 'content_block_stop', index: 0 },
  ] : [
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'test reasoning' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'opaque-signature' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'call-1', name: 'capability_probe', input: {} } },
    { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"value":' } },
    { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '"ping"}' } },
    { type: 'content_block_stop', index: 1 },
  ];
  return [start, ...blocks, { type: 'message_delta', delta: { stop_reason: text ? 'end_turn' : 'tool_use', stop_sequence: null }, usage: { output_tokens: 5 } }, { type: 'message_stop' }];
}
