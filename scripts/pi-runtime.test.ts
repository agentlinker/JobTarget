import { test } from 'node:test';
import assert from 'node:assert/strict';
import { streamFixture } from './provider-fixtures.ts';
import { streamTurn } from '../src/providers/turn.ts';
import { prepareChatImages } from '../src/providers/images.ts';
import { runtimeSchema,modelOptionsSchema } from '../src/core/pi-config.ts';
import type { TurnRequest } from '../src/providers/types.ts';

function request():TurnRequest {
  return {profile:{id:'fixture',model:'fixture',name:'fixture',version:1,protocol:'openai-responses',baseURL:'https://example.test/v1',hasKey:true,textTestedAt:null,capabilitiesTestedAt:null,
    inferenceCapabilities:{efforts:['medium'],fast:true}},apiKey:'fixture',system:'system',messages:[{role:'user',text:'question'}],
    signal:new AbortController().signal,tools:[],maxOutputTokens:200,onText(){}};
}
test('connection retry, model effort mapping, output limit and cache retention reach the SDK',async()=>{
  const req=request();req.sessionId='fixture-session';req.inference={effort:'medium',fast:true};
  req.profile.runtime=runtimeSchema.parse({cacheRetention:'long',defaultMaxTokens:160,retryPolicy:{mode:'normal',maxRetries:1,backoff:{initialDelayMs:1,maxDelayMs:2,jitterRatio:0}}});
  req.profile.modelOptions=modelOptionsSchema.parse({reasoningEfforts:{medium:'high'},maxTokens:120});
  let count=0;
  const result=await streamTurn(req,async(_url,init)=>{
    count++;const body=JSON.parse(String(init?.body));
    assert.equal(body.reasoning.effort,'high');assert.equal(body.service_tier,'priority');assert.equal(body.max_output_tokens,120);
    assert.equal(body.prompt_cache_retention,'24h');assert.equal(body.instructions,'system');
    return count===1?new Response('{}',{status:429}):streamFixture('openai-responses','完成');
  });
  assert.equal(count,2);assert.equal(result.text,'完成');
});
test('signed Responses reasoning from final snapshot survives a tool round trip',async()=>{
  const req=request();req.tools=[{name:'capability_probe',description:'probe',parameters:{type:'object',properties:{value:{type:'string'}},additionalProperties:false,required:['value']}}];
  const first=await streamTurn(req,async()=>streamFixture('openai-responses'));
  req.messages.push({role:'assistant',turn:first},{role:'tool',callId:first.calls[0].id,result:'result'});
  await streamTurn(req,async(_url,init)=>{
    const b=JSON.parse(String(init?.body));assert.ok(b.input.some((i:{encrypted_content?:string})=>i.encrypted_content==='opaque-reasoning'));
    assert.deepEqual(b.input.at(-1),{type:'function_call_output',call_id:'call-1',output:'result'});
    return streamFixture('openai-responses','ok');
  });
});
test('image modality and per-message limits are enforced before sending',async()=>{
  const image={content:'image',reviewed:true,originalFile:{name:'a.png',base64:'fixture'}};
  await assert.rejects(prepareChatImages([image],{}),/未启用图片/);
  await assert.rejects(prepareChatImages([image,image],{input:['image'],inputLimits:{images:{maxPerMessage:1}}}),/数量/);
  const req=request();const images=await prepareChatImages([image],{input:['image']});
  req.profile.modelOptions={input:['text','image']};
  req.messages=[{role:'user',text:'image',images}];
  await streamTurn(req,async(_url,init)=>{
    const b=JSON.parse(String(init?.body));assert.ok(b.input[0].content.some((c:{image_url?:string})=>c.image_url==='data:image/png;base64,fixture'));
    return streamFixture('openai-responses','ok');
  });
});
test('invalid tool JSON cannot be converted into an executable empty object',async()=>{
  const req=request();req.profile.protocol='openai-chat';
  req.tools=[{name:'capability_probe',description:'probe',parameters:{type:'object',properties:{},required:[],additionalProperties:false}}];
  await assert.rejects(streamTurn(req,async()=>{
    const response=streamFixture('openai-chat');
    const corrupt=(await response.text()).split('\n').map(line=>{
      if(!line.startsWith('data: {'))return line;
      const event=JSON.parse(line.slice(6)),call=event.choices?.[0]?.delta.tool_calls?.[0];
      if(call?.function?.arguments?.includes('ping'))call.function.arguments='not_json}';
      return 'data: '+JSON.stringify(event);
    }).join('\n');
    return new Response(corrupt,{headers:response.headers});
  }),/参数/);
});


test('catalog capacity uses returned limits, then exact public IDs, and leaves unknown models blank', async()=>{
  const {resolveLimits}=await import('../src/catalog-limits.ts');
  const base='https://example.test/v1';
  const known=resolveLimits(base,{id:'openai/gpt-5.4-mini'});
  assert.ok(known.contextWindow && known.maxTokens);
  assert.deepEqual(resolveLimits(base,{id:'openai/gpt-5.4-mini',contextWindow:32000}),{...known,contextWindow:32000});
  assert.deepEqual(resolveLimits(base,{id:'private/gpt-5.4-mini-custom'}),{contextWindow:null,maxTokens:null});
  const req=request();req.profile.catalogLimits={contextWindow:68000,maxTokens:47};
  await streamTurn(req,async(_url,init)=>{
    assert.equal(JSON.parse(String(init?.body)).max_output_tokens,47);
    return streamFixture('openai-responses','ok');
  });
});
