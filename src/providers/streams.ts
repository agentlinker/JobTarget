import type { Api, AssistantMessage, Model, StreamOptions } from '@earendil-works/pi-ai';
import { stream as chat } from '@earendil-works/pi-ai/api/openai-completions';
import { stream as responses } from '@earendil-works/pi-ai/api/openai-responses';
import { stream as anthropic } from '@earendil-works/pi-ai/api/anthropic-messages';
import { isDeepSeekResponses } from '../core/provider-presets.ts';
import { ModelOutputError, ProviderContextOverflow } from './error-guidance.ts';
import { catalogModel,effectiveImageOptions } from './catalog.ts';
import { piContext } from './messages.ts';
import type { ModelTurn, TurnRequest } from './types.ts';
import type OpenAI from 'openai';
import type Anthropic from '@anthropic-ai/sdk';

export async function piTurn(request: TurnRequest, requestFetch: typeof fetch): Promise<ModelTurn> {
  const {profile} = request, runtime = profile.runtime ?? {}, model = profile.modelOptions ?? {};
  const catalog=catalogModel(profile);
  const imageOptions=effectiveImageOptions(profile);
  const protocol = profile.protocol, fast = request.inference?.fast;
  const level = request.inference?.effort ?? (request.toolChoice === 'required' ? undefined : runtime.reasoning);
  const map = model.reasoningEfforts;
  if(level && map && !(level in map))throw Error('模型不支持连接默认思考强度，请检查配置');
  const wire = level && map !== false ? (map && level in map ? map[level] : level === 'off' ? undefined : catalog?.thinkingLevelMap?.[level as keyof NonNullable<typeof catalog.thinkingLevelMap>] ?? level) : undefined;
  if (runtime.transport?.startsWith('websocket') && protocol !== 'openai-responses') throw Error('此协议仅支持 SSE 传输');
  const descriptor = {
    id:profile.model,name:model.name ?? profile.model,provider:catalog?.provider ?? profile.connectionId ?? profile.id,
    baseUrl:profile.baseURL,input:imageOptions?.input ?? ['text'],cost:catalog?.cost ?? {input:0,output:0,cacheRead:0,cacheWrite:0},
    reasoning:Boolean(wire || profile.inferenceCapabilities?.efforts.length),
    thinkingLevelMap:map===false?undefined:map ?? catalog?.thinkingLevelMap,
    inputLimits:imageOptions?.inputLimits,
    maxTokens:model.maxTokens ?? profile.catalogLimits?.maxTokens ?? catalog?.maxTokens ?? runtime.defaultMaxTokens ?? request.maxOutputTokens,
    contextWindow:profile.context?.windowTokens ?? runtime.defaultContextWindow ?? 272000,
  } satisfies Omit<Model<Api>,'api'>;
  const ctx = piContext(request);
  let status = 0, complete: OpenAI.Responses.Response | undefined;
  const rawArguments=new Map<number,string>();
  let argumentChars=0;
  let payloadError:Error|undefined;
  let sawText = false, networkFailed=false, retryAfterMs=0;
  const options: StreamOptions = {
    apiKey:request.apiKey, signal:request.signal, maxTokens:Math.min(request.maxOutputTokens,descriptor.maxTokens),
    sessionId:request.sessionId, timeoutMs:runtime.timeoutMs ?? 60_000, maxRetries:runtime.retryPolicy ? 0 : runtime.maxRetries ?? 0, maxRetryDelayMs:runtime.maxRetryDelayMs,
    cacheRetention:runtime.cacheRetention ?? 'none', headers:runtime.headers,
    fetch:async (url,init) => {try{
      const r=await requestFetch(url,{...init,redirect:'error'});status=r.status;
      const retry=r.headers.get('retry-after');if(retry)retryAfterMs=/^\d+$/.test(retry)?Number(retry)*1000:Math.max(0,Date.parse(retry)-Date.now())||0;
      return r;
    }catch(e){networkFailed=true;throw e;}},
    onProviderStreamEvent: raw => {
      // The SDK repairs partial JSON for display. Business tools require valid final JSON.
      const append=(index:number,delta:string)=>{
        argumentChars+=delta.length;
        if(argumentChars>500_000)throw new ModelOutputError('limit','工具参数过长');
        rawArguments.set(index,(rawArguments.get(index)??'')+delta);
      };
      if(protocol==='openai-chat'){
        const choice=(raw as OpenAI.Chat.Completions.ChatCompletionChunk).choices[0];
        for(const c of choice?.delta.tool_calls??[])if(c.function?.arguments)append(c.index,c.function.arguments);
        if(choice?.delta.refusal){payloadError=new ModelOutputError('refusal','模型拒绝输出');throw payloadError;}
        return;
      }
      if(protocol==='anthropic-messages'){
        const e=raw as Anthropic.Messages.RawMessageStreamEvent;
        if(e.type==='content_block_delta' && e.delta.type==='input_json_delta')append(e.index,e.delta.partial_json);
        return;
      }
      const event = raw as OpenAI.Responses.ResponseStreamEvent;
      if(event.type==='response.completed') complete=event.response;
      if(event.type==='response.output_text.delta'){request.onText(event.delta); sawText=true;}
    },
    onPayload: raw => {
      const body = {...raw as Record<string,unknown>};
      if(protocol==='openai-chat'){
        if(wire && !model.compat?.thinkingFormat && !runtime.compat?.thinkingFormat && (model.compat?.supportsReasoningEffort ?? runtime.compat?.supportsReasoningEffort ?? true)) body.reasoning_effort=wire;
        if(fast)body.service_tier='priority';
      } else if(protocol==='openai-responses'){
        body.instructions=request.system;
        // Preserve the string form for gateways that only accept plain user text in this shape.
        if(Array.isArray(body.input))for(const item of body.input){
          if(item.role==='user' && Array.isArray(item.content) && item.content.length===1 && item.content[0].type==='input_text')item.content=item.content[0].text;
        }
        if(wire) body.reasoning={effort:wire};
        if(isDeepSeekResponses(profile)){
          delete body.store; delete body.include;
          if(!wire && request.toolChoice==='required')body.reasoning={effort:'none'};
        }else{body.store=false;body.include=['reasoning.encrypted_content'];}
        if(fast)body.service_tier='priority';
      } else {
        if(wire){
          const budget=level && runtime.thinkingBudgets?.[level as keyof typeof runtime.thinkingBudgets];
          if(budget){body.thinking={type:'enabled',budget_tokens:budget};}
          else{body.thinking={type:'adaptive'};body.output_config={effort:wire};}
        }
        if(fast)body.speed='fast';
      }
      if(descriptor.inputLimits?.maxRequestBytes && new TextEncoder().encode(JSON.stringify(body)).length>descriptor.inputLimits.maxRequestBytes)
        {payloadError=Error('请求超过模型 maxRequestBytes 限制');throw payloadError;}
      return body;
    },
  };
  const stream = protocol==='openai-chat'
    ? chat({...descriptor,api:'openai-completions',compat:{...runtime.compat,...model.compat}},ctx,{...options,thinkingBudgets:runtime.thinkingBudgets,reasoningEffort:level==='off'||level==='none'||!wire?undefined:level,toolChoice:request.toolChoice})
    : protocol==='openai-responses'
    ? responses({...descriptor,api:'openai-responses'},ctx,{...options,toolChoice:request.toolChoice})
    : anthropic({...descriptor,api:'anthropic-messages'},ctx,{...options,toolChoice:request.toolChoice==='required'?'any':request.toolChoice});
  for await(const event of stream) if(event.type==='text_delta' && protocol!=='openai-responses') request.onText(event.delta);
  const result=await stream.result();
  request.signal.throwIfAborted();
  if(payloadError)throw payloadError;
  if(!['stop','toolUse'].includes(result.stopReason)){
    if(/context_length_exceeded|maximum context length|prompt is too long/i.test(result.errorMessage ?? ''))throw new ProviderContextOverflow();
    if(status>=400)throw Object.assign(new Error('模型请求失败'),{status,retryAfterMs});
    if(networkFailed)throw Object.assign(new Error('模型网络连接失败'),{failureCode:'TRANSPORT'});
    throw new ModelOutputError('stream','模型输出未完整结束');
  }
  for(const args of rawArguments.values()){
    try{JSON.parse(args);}catch{throw new ModelOutputError('tool','工具参数不是有效 JSON');}
  }
  if(protocol==='openai-responses') applyResponseSnapshot(result,complete);
  if(result.content.some(block=>block.type==='toolCall' && block.argumentsError))throw new ModelOutputError('tool','模型返回了无效工具参数');
  const text=result.content.flatMap(c=>c.type==='text'?[c.text]:[]).join('');
  if(protocol==='openai-responses'&&!sawText&&text)request.onText(text);
  const calls=result.content.flatMap(c=>c.type==='toolCall'?[{id:protocol==='openai-responses'?c.id.split('|')[0]:c.id,name:c.name,arguments:JSON.stringify(c.arguments)}]:[]);
  return {text,calls,native:{protocol,message:result},usage:{inputTokens:result.usage.input+result.usage.cacheRead+result.usage.cacheWrite,outputTokens:result.usage.output}};
}

// Some gateways emit an item only in response.completed. Prefer SDK blocks so their
// replay metadata survives; use the authoritative snapshot to fill missing items.
function applyResponseSnapshot(message:AssistantMessage,response?:OpenAI.Responses.Response) {
  if(response?.status!=='completed'||response.error||!Array.isArray(response.output))
    throw new ModelOutputError('stream','模型未返回完整快照');
  const parsed=message.content;
  const content:AssistantMessage['content']=[];
  for(const item of response.output){
    if(item.type==='reasoning'){
      content.push({type:'thinking',thinking:(item.summary??[]).map(x=>x.text).join(''),thinkingSignature:JSON.stringify(item)});
    } else if(item.type==='message'){
      if(item.content.some(b=>b.type==='refusal'))throw new ModelOutputError('refusal','模型拒绝输出');
      const text=item.content.map(b=>b.type==='output_text'?b.text:'').join('');
      const known=parsed.find(b=>b.type==='text' && b.text===text && b.textSignature && 
        (b.textSignature===item.id || b.textSignature.includes(JSON.stringify(item.id))));
      content.push(known ?? {type:'text',text,textSignature:item.id?JSON.stringify({v:1,id:item.id,phase:item.phase}):undefined});
    } else if(item.type==='function_call'){
      if(!item.call_id || item.call_id.includes('|'))throw new ModelOutputError('tool','无效工具标识');
      let args;
      try{args=JSON.parse(item.arguments);}catch{throw new ModelOutputError('tool','工具参数不是有效 JSON');}
      const known=parsed.find(b=>b.type==='toolCall'&&b.id.split('|')[0]===item.call_id);
      content.push({...known,type:'toolCall',id:item.id?item.call_id+'|'+item.id:item.call_id,name:item.name,arguments:args});
    }
  }
  message.content=content;
}
