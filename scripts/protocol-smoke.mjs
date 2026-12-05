import {streamFixture} from "./provider-fixtures.ts";
import {DatabaseSync} from "node:sqlite";
import {mkdtemp,readFile} from "node:fs/promises";
import {createServer} from "node:http";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {spawn} from "node:child_process";
import {createInterface} from "node:readline";
import {once} from "node:events";
import assert from "node:assert/strict";
const dir=await mkdtemp(join(tmpdir(),"jobtarget-protocol-"));
const db=new DatabaseSync(join(dir,"models.sqlite"));
db.exec(await readFile("src-tauri/src/model-schema.sql","utf8"));
const protocols=["openai-chat","anthropic-messages","openai-responses"];
const requests={},textRequests={},probeRequests={};let cancelled=false;
const finishStream = new Map();
const server=createServer(async(req,res)=>{
 try{
 if(req.url==="/v1/models" && req.method==="GET"){assert.equal(req.headers.authorization,"Bearer fixture");res.end(JSON.stringify({data:[{id:"variant"},{id:"custom-only"}]}));return;}
 const p=({"/v1/chat/completions":"openai-chat","/v1/messages":"anthropic-messages","/v1/responses":"openai-responses"})[req.url];assert.ok(p);
 assert.equal(p==="anthropic-messages"?req.headers["x-api-key"]:req.headers.authorization,p==="anthropic-messages"?"fixture":"Bearer fixture");
 let raw="";for await(const c of req)raw+=c;
 const body=JSON.parse(raw);assert.equal(body.model,"variant");
 if(!body.stream){
   const count=textRequests[p]=(textRequests[p]??0)+1;
   if(p==="openai-responses"&&count===2){res.on("close",()=>{cancelled=true});return}
   if(p==="openai-responses"&&count===3){res.writeHead(404,{"content-type":"application/json"});res.end(JSON.stringify({error:{message:"private-fixture"}}));return}
   res.writeHead(200,{"content-type":"application/json"});
   res.end(JSON.stringify(p==="openai-chat"?{choices:[{message:{content:"OK"}}]}:p==="anthropic-messages"?{content:[{type:"text",text:"OK"}]}:{object:"response",output:[{type:"message",content:[{type:"output_text",text:"OK"}]}]}));return;
 }
 if(!body.tools?.length){
   assert.equal(body.max_completion_tokens??body.max_output_tokens??body.max_tokens,96);
   res.writeHead(200,{"content-type":"text/event-stream"});res.end(await streamFixture(p,"练习记录").text());return;
 }
 if(body.tools?.some(t=>(t.name??t.function?.name)==="capability_probe")){
   const n=probeRequests[p]=(probeRequests[p]??0)+1;
   const last=(body.input??body.messages).at(-1);
   const proof=n===1?undefined:JSON.parse(last.output??(typeof last.content==="string"?last.content:last.content[0].content)).proof;
   if(n===2)assert.match(proof,/^proof-/);
   res.writeHead(200,{"content-type":"text/event-stream"});res.end(await streamFixture(p,proof).text());return;
 }
 if(p==="openai-chat"){assert.equal(body.service_tier,"priority");assert.equal(body.reasoning_effort,"high");}
 else if(p==="openai-responses"){assert.equal(body.service_tier,"priority");assert.equal(body.reasoning.effort,"high");}
 else {assert.equal(body.speed,"fast");assert.equal(body.output_config.effort,"high");assert.ok(req.headers["anthropic-beta"]);}
 const n=requests[p]=(requests[p]??0)+1;
 let answer;
 if(n===2||n===3){
 const last=(body.input??body.messages).at(-1);
 const value=p==="openai-responses"?last.output:p==="openai-chat"?last.content:last.content[0].content;
 assert.equal(p==="openai-responses"?last.call_id:p==="openai-chat"?last.tool_call_id:last.content[0].tool_use_id,"call-"+(n-1));
 if(p==="anthropic-messages")assert.equal(body.messages.at(-2).content[0].signature,"opaque-signature");
 const receipt=JSON.parse(value).receipt;assert.ok(/^JT-\d+$/.test(receipt));if(n===3)answer=receipt;
 }
 let events=await streamFixture(p,answer).text();
 if(p==="openai-responses")events=events.replaceAll('{"value":"ping"}'.replaceAll('"','\\"'),"{}");
 if(n===2)events=events.replaceAll("call-1","call-2");
 events=events.replaceAll("capability_probe","read_practice_summary").replaceAll('{\\"value\\":','{').replaceAll('\\"ping\\"}','}');
 res.writeHead(200,{"Content-Type":"text/event-stream"});
 if(n===3){
   const frames=events.split("\n\n");
   const index=frames.findIndex(f=>f.includes(p==="openai-chat"?'"content":"JT"':p==="openai-responses"?"response.output_text.delta":"text_delta"));
   assert.ok(index>=0);
   // Keep the final frame pending until this window has rendered the partial receipt.
   finishStream.set(p, () => res.end(frames.slice(index+1).join("\n\n")));
   res.once("close", () => finishStream.delete(p));
   res.write(frames.slice(0,index+1).join("\n\n")+"\n\n");
 }else res.end(events);
 }catch(e){res.destroy();console.error(e);process.exitCode=1;}
});
await new Promise(ok=>server.listen(0,"127.0.0.1",ok));
try{
 for(const protocol of protocols){
 const id=protocol;
 db.prepare("INSERT INTO model_profiles(id,name,protocol,base_url,model,version,credential) VALUES(?,?,?,?,?,1,?)").run(id,"验收连接-"+protocol,protocol,"http://127.0.0.1:"+server.address().port+"/v1","default",Buffer.from("fixture"));
 const child=spawn(resolve(process.env.JT_SMOKE_BINARY ?? "src-tauri/target/debug/jobtarget"),[],{
   env:{...process.env,JT_TEST_MODE:"protocol-"+protocol,JT_TEST_DIR:dir},
   stdio:["ignore","pipe","inherit"],timeout:90000
 });
 let sawPartial=false, report;
 const output=createInterface({input:child.stdout});
 output.on("line", line=>{
   if(line==="JT_PROTOCOL_STREAM_VISIBLE"){
     const finish=finishStream.get(protocol);
     if(finish && !sawPartial){sawPartial=true;finish();}
   }else{
     console.log(line);
     if(line.startsWith("JT_SMOKE "))report=line.slice("JT_SMOKE ".length);
   }
 });
 const [code,signal]=await once(child,"close");
 assert.equal(code,0,`${protocol} 进程退出异常：signal=${signal}，业务请求=${requests[protocol]??0}，已显示首段=${sawPartial}，结果=${report??"未收到"}`);
 assert.ok(sawPartial && report && JSON.parse(report).ok,"缺少流式展示或完成回执："+protocol);
 assert.equal(requests[protocol],3);assert.equal(probeRequests[protocol],2);assert.equal(textRequests[protocol],protocol==="openai-responses"?4:1);
 const state=db.prepare("SELECT text_tested_at,capabilities_tested_at FROM model_variants WHERE profile_id=?").get(id);
 assert.ok(state.text_tested_at&&state.capabilities_tested_at);
 assert.equal(db.prepare("SELECT capabilities_tested_at FROM model_profiles WHERE id=?").get(id).capabilities_tested_at,null);
 if(protocol==="openai-responses")assert.ok(cancelled);
 }
}finally{db.close();server.closeAllConnections();server.close();}
